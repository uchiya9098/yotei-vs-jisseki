// 実績の集計（純関数）: イラスト時間の集計と、タイトル別の実績統計（AI用データ出力で使う）
// 方針: 「時間を本人が確認した（time_confirmed = true）」かつ「時間がある」実績だけを数える。
//       未確認の過去実績は含めず、除外した件数を別に返して画面に出す（推測で補わない）。

import type { ActualLog } from "@/types/database";
import { CREATIVE_CATEGORY_ID, normalizeForMatch, resolveCategoryId, type CategoryDef } from "@/lib/categories";
import { addDays, getActualMinutes, parseDateKey, startOfWeek, toDateKey } from "@/lib/utils";
import { median, normalizeActivityTitle } from "@/lib/estimate-reference";

export type CountedActual = { actual: ActualLog; minutes: number; categoryId: string };

/** 集計の対象にできる実績と、時間未確認で除外した件数 */
export function pickCountable(
  actuals: ActualLog[],
  categories: CategoryDef[]
): { counted: CountedActual[]; excludedUnconfirmed: number; excludedNoTime: number } {
  const counted: CountedActual[] = [];
  let excludedUnconfirmed = 0;
  let excludedNoTime = 0;
  for (const a of actuals) {
    const m = getActualMinutes(a);
    if (m === null || m <= 0) { excludedNoTime++; continue; }
    if (a.time_confirmed !== true) { excludedUnconfirmed++; continue; }
    counted.push({ actual: a, minutes: m, categoryId: resolveCategoryId(a.category, a.title, categories) });
  }
  return { counted, excludedUnconfirmed, excludedNoTime };
}

/** イラスト関連か: カテゴリが「創作」、またはカテゴリ名／タイトルに「イラスト」を含む */
export function isIllustration(c: CountedActual, categories: CategoryDef[]): boolean {
  if (c.categoryId === CREATIVE_CATEGORY_ID) return true;
  const catName = categories.find((x) => x.id === c.categoryId)?.name ?? "";
  return normalizeForMatch(catName).includes("イラスト") || normalizeForMatch(c.actual.title).includes("イラスト");
}

export type IllustrationStats = {
  total: number; // 累計（渡された履歴の範囲内）
  sessions: number;
  thisWeek: number;
  lastWeek: number;
  thisMonth: number;
  lastMonth: number;
  weekly: { weekStart: string; minutes: number }[]; // 直近8週（古い順）
  topTitles: { title: string; minutes: number; count: number }[]; // 上位5件
  firstDate: string | null; // 集計に含まれる最も古い日
  excludedUnconfirmed: number; // 関連候補のうち時間未確認で除外した件数
};

function sumBetween(items: CountedActual[], from: string, toExclusive: string) {
  return items.filter((i) => i.actual.date >= from && i.actual.date < toExclusive).reduce((s, i) => s + i.minutes, 0);
}

export function computeIllustrationStats(
  actuals: ActualLog[],
  categories: CategoryDef[],
  todayKey: string
): IllustrationStats {
  const { counted } = pickCountable(actuals, categories);
  const items = counted.filter((c) => isIllustration(c, categories));

  // 除外件数は「イラスト関連と判定されるが未確認」の件数
  let excludedUnconfirmed = 0;
  for (const a of actuals) {
    const m = getActualMinutes(a);
    if (m === null || m <= 0 || a.time_confirmed === true) continue;
    const cid = resolveCategoryId(a.category, a.title, categories);
    if (isIllustration({ actual: a, minutes: m, categoryId: cid }, categories)) excludedUnconfirmed++;
  }

  const today = parseDateKey(todayKey);
  const wk = startOfWeek(today);
  const thisWeekStart = toDateKey(wk);
  const nextWeekStart = toDateKey(addDays(wk, 7));
  const lastWeekStart = toDateKey(addDays(wk, -7));
  const monthStart = toDateKey(new Date(today.getFullYear(), today.getMonth(), 1));
  const nextMonthStart = toDateKey(new Date(today.getFullYear(), today.getMonth() + 1, 1));
  const lastMonthStart = toDateKey(new Date(today.getFullYear(), today.getMonth() - 1, 1));

  const weekly: { weekStart: string; minutes: number }[] = [];
  for (let i = 7; i >= 0; i--) {
    const s = addDays(wk, -7 * i);
    weekly.push({ weekStart: toDateKey(s), minutes: sumBetween(items, toDateKey(s), toDateKey(addDays(s, 7))) });
  }

  const byTitle = new Map<string, { title: string; minutes: number; count: number }>();
  for (const i of items) {
    const key = normalizeActivityTitle(i.actual.title);
    const cur = byTitle.get(key) ?? { title: key, minutes: 0, count: 0 };
    cur.minutes += i.minutes;
    cur.count += 1;
    byTitle.set(key, cur);
  }

  return {
    total: items.reduce((s, i) => s + i.minutes, 0),
    sessions: items.length,
    thisWeek: sumBetween(items, thisWeekStart, nextWeekStart),
    lastWeek: sumBetween(items, lastWeekStart, thisWeekStart),
    thisMonth: sumBetween(items, monthStart, nextMonthStart),
    lastMonth: sumBetween(items, lastMonthStart, monthStart),
    weekly,
    topTitles: [...byTitle.values()].sort((a, b) => b.minutes - a.minutes).slice(0, 5),
    firstDate: items.length ? items.map((i) => i.actual.date).sort()[0] : null,
    excludedUnconfirmed
  };
}

export type IllustrationPeriodStats = {
  minutes: number;
  sessions: number;
  topTitles: { title: string; minutes: number; count: number }[];
  excludedUnconfirmed: number;
};

/** 指定期間 [from, toExclusive) のイラスト集計。週次サマリーの表示期間に合わせて使う */
export function computeIllustrationPeriodStats(
  actuals: ActualLog[],
  categories: CategoryDef[],
  from: string,
  toExclusive: string
): IllustrationPeriodStats {
  const { counted } = pickCountable(actuals, categories);
  const items = counted.filter(
    (c) => isIllustration(c, categories) && c.actual.date >= from && c.actual.date < toExclusive
  );

  let excludedUnconfirmed = 0;
  for (const a of actuals) {
    if (a.date < from || a.date >= toExclusive) continue;
    const m = getActualMinutes(a);
    if (m === null || m <= 0 || a.time_confirmed === true) continue;
    const cid = resolveCategoryId(a.category, a.title, categories);
    if (isIllustration({ actual: a, minutes: m, categoryId: cid }, categories)) excludedUnconfirmed++;
  }

  const byTitle = new Map<string, { title: string; minutes: number; count: number }>();
  for (const i of items) {
    const key = normalizeActivityTitle(i.actual.title);
    const cur = byTitle.get(key) ?? { title: key, minutes: 0, count: 0 };
    cur.minutes += i.minutes;
    cur.count += 1;
    byTitle.set(key, cur);
  }

  return {
    minutes: items.reduce((s, i) => s + i.minutes, 0),
    sessions: items.length,
    topTitles: [...byTitle.values()].sort((a, b) => b.minutes - a.minutes).slice(0, 5),
    excludedUnconfirmed
  };
}

export type TitleStat = {
  title: string;
  categoryId: string;
  count: number;
  totalMinutes: number;
  medianMinutes: number;
  minMinutes: number;
  maxMinutes: number;
  lastDate: string;
};

/** タイトル別の実績統計（確認済みの時間のみ）。合計時間の多い順 */
export function computeTitleStats(actuals: ActualLog[], categories: CategoryDef[]): TitleStat[] {
  const { counted } = pickCountable(actuals, categories);
  const groups = new Map<string, CountedActual[]>();
  for (const c of counted) {
    const key = normalizeActivityTitle(c.actual.title);
    if (!key) continue;
    const l = groups.get(key) ?? [];
    l.push(c);
    groups.set(key, l);
  }
  const out: TitleStat[] = [];
  for (const [title, list] of groups) {
    const mins = list.map((l) => l.minutes);
    out.push({
      title,
      categoryId: list[0].categoryId,
      count: list.length,
      totalMinutes: mins.reduce((s, m) => s + m, 0),
      medianMinutes: median(mins),
      minMinutes: Math.min(...mins),
      maxMinutes: Math.max(...mins),
      lastDate: list.map((l) => l.actual.date).sort().at(-1)!
    });
  }
  return out.sort((a, b) => b.totalMinutes - a.totalMinutes);
}

export function computeCategoryTotals(
  actuals: ActualLog[],
  categories: CategoryDef[]
): { categoryId: string; name: string; minutes: number }[] {
  const { counted } = pickCountable(actuals, categories);
  const m = new Map<string, number>();
  for (const c of counted) m.set(c.categoryId, (m.get(c.categoryId) ?? 0) + c.minutes);
  return categories
    .map((c) => ({ categoryId: c.id, name: c.name, minutes: m.get(c.id) ?? 0 }))
    .filter((c) => c.minutes > 0)
    .sort((a, b) => b.minutes - a.minutes);
}
