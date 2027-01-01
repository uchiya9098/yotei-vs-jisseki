"use client";

import { useMemo } from "react";
import type { TaskDiff } from "@/types/database";
import { formatMinutes, cn } from "@/lib/utils";
import type { CategoryDef } from "@/lib/categories";
import CategoryBreakdown from "@/components/CategoryBreakdown";

type Props = {
  diffs: TaskDiff[];
  categories: CategoryDef[];
};

/**
 * 本日の集計。主役はカテゴリ別時間配分。
 * 予定と実績のズレは下部の折りたたみに下げる（あまり見ないため）。
 */
export default function DiffSummary({ diffs, categories }: Props) {
  const actuals = useMemo(
    () => diffs.flatMap((d) => d.actuals),
    [diffs]
  );
  const hasTasks = diffs.some((d) => d.task);

  return (
    <div className="space-y-4">
      <CategoryBreakdown actuals={actuals} categories={categories} title="本日のカテゴリ別 時間配分" />
      {hasTasks && <DiffDetails diffs={diffs} />}
    </div>
  );
}

function DiffDetails({ diffs }: { diffs: TaskDiff[] }) {
  const stats = useMemo(() => {
    const withBoth = diffs.filter((d) => d.diffMinutes !== null);
    const totalOver = withBoth.reduce((sum, d) => sum + Math.max(0, d.diffMinutes ?? 0), 0);
    const totalUnder = withBoth.reduce((sum, d) => sum + Math.min(0, d.diffMinutes ?? 0), 0);
    const taskCount = diffs.filter((d) => d.task).length;
    const completedCount = diffs.filter((d) => d.task?.is_completed).length;
    const achievementRate = taskCount > 0 ? Math.round((completedCount / taskCount) * 100) : 0;
    return { totalOver, totalUnder, achievementRate };
  }, [diffs]);

  return (
    <details className="rounded-card border border-line bg-white p-4">
      <summary className="cursor-pointer text-sm font-bold text-ink/50">
        予定とのズレ（達成率 {stats.achievementRate}%／超過 +{formatMinutes(stats.totalOver)}／短縮 {formatMinutes(stats.totalUnder)}）
      </summary>
      <ul className="scrollbar-thin mt-3 max-h-72 space-y-1.5 overflow-y-auto overscroll-contain pr-0.5">
        {diffs.map((d, i) => {
          const label = d.task?.title ?? d.actual?.title ?? "";
          const diff = d.diffMinutes;
          const unrecorded = !!d.task && d.actuals.length === 0;
          const unlinked = !d.task;
          return (
            <li
              key={d.task?.id ?? d.actual?.id ?? i}
              className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-sm"
            >
              <span className="truncate text-ink/80">{label}</span>
              <span
                className={cn(
                  "shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold",
                  diff === null && "bg-paper text-ink/30",
                  diff !== null && diff > 0 && "bg-over/10 text-over",
                  diff !== null && diff < 0 && "bg-under/10 text-under",
                  diff === 0 && "bg-plan/10 text-plan"
                )}
              >
                {diff === null ? (unrecorded ? "未記録" : unlinked && d.actualMinutes !== null ? formatMinutes(d.actualMinutes) : "―") : diff === 0 ? "予定通り" : `${diff > 0 ? "+" : ""}${formatMinutes(diff)}`}
              </span>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
