"use client";

import { useMemo } from "react";
import { Palette } from "lucide-react";
import type { ActualLog, PeriodMode } from "@/types/database";
import type { CategoryDef } from "@/lib/categories";
import {
  computeIllustrationPeriodStats,
  computeIllustrationStats
} from "@/lib/activity-stats";
import { addDays, addMonths, formatMinutes, parseDateKey, toDateKey } from "@/lib/utils";

/** イラストの週目標（分） */
export const ILLUSTRATION_WEEKLY_GOAL_MINUTES = 20 * 60;

/**
 * イラスト集計（振り返り画面に常時表示）。
 * 週表示では表示中の週のイラスト時間と週20時間目標との差、
 * 月表示では表示中の月の合計と週平均換算（目標との差）を出す。
 * 累計・直近8週は全期間の履歴（historyActuals）が読み込めたときだけ添える。
 */
export default function IllustrationStatsSection({
  actuals,
  historyActuals,
  categories,
  mode,
  rangeStartKey,
  rangeEndKey,
  isCurrentPeriod
}: {
  /** 表示期間内の実績 */
  actuals: ActualLog[];
  /** 全期間の実績（読み込み中は null） */
  historyActuals: ActualLog[] | null;
  categories: CategoryDef[];
  mode: PeriodMode;
  rangeStartKey: string;
  rangeEndKey: string;
  isCurrentPeriod: boolean;
}) {
  const rangeEndExclusiveKey = toDateKey(addDays(parseDateKey(rangeEndKey), 1));

  const period = useMemo(
    () => computeIllustrationPeriodStats(actuals, categories, rangeStartKey, rangeEndExclusiveKey),
    [actuals, categories, rangeStartKey, rangeEndExclusiveKey]
  );

  // 前の期間（先週／先月）との比較は全期間の履歴から出す
  const previous = useMemo(() => {
    if (!historyActuals) return null;
    const start = parseDateKey(rangeStartKey);
    const prevStart = mode === "week" ? addDays(start, -7) : addMonths(start, -1);
    return computeIllustrationPeriodStats(
      historyActuals,
      categories,
      toDateKey(prevStart),
      rangeStartKey
    );
  }, [historyActuals, categories, mode, rangeStartKey]);

  // 累計と直近8週は表示期間の終わりを基準にする（過去の週・月へ移動したらその時点まで）
  const history = useMemo(
    () =>
      historyActuals
        ? computeIllustrationStats(
            historyActuals.filter((a) => a.date <= rangeEndKey),
            categories,
            rangeEndKey
          )
        : null,
    [historyActuals, categories, rangeEndKey]
  );
  const maxWeek = Math.max(1, ...(history?.weekly.map((w) => w.minutes) ?? [1]));

  const periodLabel =
    mode === "week" ? (isCurrentPeriod ? "今週" : "この週") : isCurrentPeriod ? "今月" : "この月";
  const previousLabel = mode === "week" ? "先週" : "先月";

  // 目標との差：週表示はその週の合計、月表示は週平均換算で比べる
  const rangeDays =
    Math.round((parseDateKey(rangeEndKey).getTime() - parseDateKey(rangeStartKey).getTime()) / 86400000) + 1;
  const weeklyAverage = mode === "month" ? Math.round((period.minutes / rangeDays) * 7) : period.minutes;
  const goalDiff = weeklyAverage - ILLUSTRATION_WEEKLY_GOAL_MINUTES;
  const goalPct = Math.min(100, (weeklyAverage / ILLUSTRATION_WEEKLY_GOAL_MINUTES) * 100);

  return (
    <section className="rounded-card border border-line bg-white p-4">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-1.5 font-display text-sm font-bold text-ink/70">
          <Palette size={14} className="text-actual" /> イラスト集計
        </h2>
        <p className="text-[11px] text-ink/40">目標 週{formatMinutes(ILLUSTRATION_WEEKLY_GOAL_MINUTES)}</p>
      </div>

      <div className="rounded-lg bg-actual/10 px-3 py-3 text-center">
        <p className="text-2xl font-bold text-actual">{formatMinutes(period.minutes)}</p>
        <p className="text-[11px] text-ink/50">
          {periodLabel}のイラスト時間（{period.sessions}回）
          {mode === "month" && `／週平均 ${formatMinutes(weeklyAverage)}`}
        </p>
        <div
          className="mx-auto mt-2 h-2.5 max-w-sm overflow-hidden rounded-full bg-white"
          role="img"
          aria-label={`週20時間目標の${goalPct.toFixed(0)}%`}
        >
          <div className="h-full rounded-full bg-actual" style={{ width: `${goalPct}%` }} />
        </div>
        <p className="mt-1.5 text-xs font-semibold text-ink/70">
          {goalDiff >= 0
            ? `週20時間目標を達成（+${formatMinutes(goalDiff)}）`
            : `週20時間目標まであと ${formatMinutes(-goalDiff)}`}
          {mode === "month" && "（週平均換算）"}
        </p>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-2 text-center text-xs">
        <div className="rounded-lg border border-line px-2 py-2">
          <dt className="text-[10px] text-ink/50">{previousLabel}</dt>
          <dd className="text-sm font-semibold text-ink">
            {previous ? formatMinutes(previous.minutes) : "―"}
          </dd>
        </div>
        <div className="rounded-lg border border-line px-2 py-2">
          <dt className="text-[10px] text-ink/50">
            累計{history?.firstDate ? `（${history.firstDate} 以降）` : ""}
          </dt>
          <dd className="text-sm font-semibold text-ink">
            {history ? `${formatMinutes(history.total)}（${history.sessions}回）` : "読み込み中…"}
          </dd>
        </div>
      </dl>

      {history && (
        <div className="mt-4">
          <h3 className="mb-1 text-xs font-bold text-ink/60">直近8週（週ごとの合計）</h3>
          <ul className="space-y-1">
            {history.weekly.map((w) => (
              <li key={w.weekStart} className="flex items-center gap-2 text-[11px] text-ink/60">
                <span className="w-12 shrink-0">{w.weekStart.slice(5).replace("-", "/")}〜</span>
                <span className="relative h-2 flex-1 overflow-hidden rounded-full bg-paper">
                  <span
                    className="block h-full rounded-full bg-actual"
                    style={{ width: `${(w.minutes / maxWeek) * 100}%` }}
                  />
                </span>
                <span className="w-16 shrink-0 text-right">{formatMinutes(w.minutes)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {period.topTitles.length > 0 && (
        <div className="mt-4">
          <h3 className="mb-1 text-xs font-bold text-ink/60">{periodLabel}の内訳（タイトル別・上位）</h3>
          <ul className="space-y-1 text-xs">
            {period.topTitles.map((t) => (
              <li
                key={t.title}
                className="flex justify-between gap-2 rounded-lg border border-line px-3 py-1.5"
              >
                <span className="truncate">{t.title}</span>
                <span className="shrink-0 text-ink/60">
                  {formatMinutes(t.minutes)}（{t.count}回）
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="mt-3 text-[11px] text-ink/40">
        対象は、カテゴリが「創作」の実績、またはカテゴリ名・タイトルに「イラスト」を含む実績です。時間を本人が入力・確認したものだけを集計しています
        {period.excludedUnconfirmed > 0
          ? `（${periodLabel}で時間が未確認のため含めていない実績: ${period.excludedUnconfirmed}件。実績の「確認済みにする」で含められます）`
          : ""}
        。
      </p>
    </section>
  );
}
