// AIにスケジュール案を作ってもらうための Markdown を組み立てる（純関数）。
// 出力は「集計済みの事実」だけ。推測や予測は含めない。AIの返答は
//   HH:MM~HH:MM タスク名
// の1行1タスク形式にそろえ、「予定として一括登録」にそのまま貼り付けられる。

import type { ActualLog, Task } from "@/types/database";
import { buildTaskDiffs, formatMinutes } from "@/lib/utils";
import { computeWeeklyInsights } from "@/lib/weekly-insights";
import { computeCategoryTotals, computeTitleStats, pickCountable } from "@/lib/activity-stats";
import { getCategoryName, type CategoryDef } from "@/lib/categories";

export type AiExportInput = {
  tasks: Task[];
  actuals: ActualLog[];
  categories: CategoryDef[];
  fromDate: string;
  toDate: string; // 期間の終わり（含む）
  todayKey: string;
  targetDate?: string; // 予定を作ってほしい日。省略すると集計部分だけを返す（お願い文を付けない）
  constraints?: string; // ユーザーの条件（自由記入）
};

export function buildAiExportMarkdown(input: AiExportInput): string {
  const { categories } = input;
  const tasks = input.tasks.filter((t) => t.date >= input.fromDate && t.date <= input.toDate);
  const actuals = input.actuals.filter((a) => a.date >= input.fromDate && a.date <= input.toDate);
  const stats = computeTitleStats(actuals, categories);
  const cats = computeCategoryTotals(actuals, categories);
  const { excludedUnconfirmed, excludedNoTime } = pickCountable(actuals, categories);
  const insights = computeWeeklyInsights(tasks, actuals, buildTaskDiffs(tasks, actuals), input.todayKey);

  const L: string[] = [];
  L.push(`# 実績データ（${input.fromDate} 〜 ${input.toDate}）`);
  L.push("");
  L.push("時間は、本人が入力・確認した実績のみを集計しています。");
  if (excludedUnconfirmed > 0 || excludedNoTime > 0) {
    L.push(`集計から除外: 時間が未確認 ${excludedUnconfirmed}件 / 時間が未入力 ${excludedNoTime}件`);
  }
  L.push("");
  L.push("## カテゴリ別の合計");
  if (cats.length === 0) L.push("- （集計できる実績がありません）");
  for (const c of cats) L.push(`- ${c.name}: ${formatMinutes(c.minutes)}`);
  L.push("");
  L.push("## タスク別の実績（合計の多い順）");
  if (stats.length === 0) L.push("- （集計できる実績がありません）");
  for (const s of stats.slice(0, 40)) {
    const range = s.minMinutes === s.maxMinutes ? formatMinutes(s.minMinutes) : `${formatMinutes(s.minMinutes)}〜${formatMinutes(s.maxMinutes)}`;
    L.push(
      `- ${s.title}［${getCategoryName(s.categoryId, categories)}］: ${s.count}回 / 合計${formatMinutes(s.totalMinutes)} / 中央値${formatMinutes(s.medianMinutes)} / 範囲${range} / 最終${s.lastDate}`
    );
  }
  L.push("");
  L.push("## 予定とのズレの傾向");
  if (insights.comparedCount === 0) {
    L.push("- （予定と実績を比べられるデータがありません）");
  } else {
    L.push(`- 比較できた予定: ${insights.comparedCount}件`);
    if (insights.overActivities.length)
      L.push(`- 予定より長くなりやすい: ${insights.overActivities.map((a) => `${a.title}（平均+${formatMinutes(Math.round(a.diffMinutes / a.count))}）`).join("、")}`);
    if (insights.underActivities.length)
      L.push(`- 予定より短くなりやすい: ${insights.underActivities.map((a) => `${a.title}（平均-${formatMinutes(Math.round(Math.abs(a.diffMinutes) / a.count))}）`).join("、")}`);
  }
  if (insights.reasonCounts.length) {
    L.push(`- 記録されたズレの理由: ${insights.reasonCounts.map((r) => `${r.label} ${r.count}件`).join("、")}`);
  }
  if (!input.targetDate) return L.join("\n");

  L.push("");
  L.push("---");
  L.push("");
  L.push("# お願い");
  L.push(`${input.targetDate} のスケジュール案を作ってください。上のデータは過去の実績の集計です。`);
  L.push("");
  L.push("## 条件");
  L.push((input.constraints ?? "").trim() ? (input.constraints ?? "").trim() : "（特になし）");
  L.push("");
  L.push("## 出力形式");
  L.push("- 1行に1タスク、`HH:MM~HH:MM タスク名` の形式だけで出力してください。");
  L.push("- 例: `09:00~10:30 講義`");
  L.push("- 説明文・見出し・番号・記号は付けないでください。");
  L.push("- 日付をまたがない時間帯にしてください。");
  return L.join("\n");
}
