"use client";

import { useMemo } from "react";
import type { TaskDiff } from "@/types/database";
import { formatMinutes, cn } from "@/lib/utils";
import { getCategoryName, resolveCategoryId, type CategoryDef } from "@/lib/categories";

type Props = {
  diffs: TaskDiff[];
  categories: CategoryDef[];
};

export default function DiffSummary({ diffs, categories }: Props) {
  // 予定がある日だけ「予定 vs 実績」の比較表示。予定が無い日は実績ログ中心の表示にする
  const hasTasks = diffs.some((d) => d.task);
  if (!hasTasks) return <LogSummary diffs={diffs} categories={categories} />;
  return <CompareSummary diffs={diffs} />;
}

function LogSummary({ diffs, categories }: Props) {
  const { total, noTime, byCategory } = useMemo(() => {
    const m = new Map<string, number>();
    let total = 0;
    let noTime = 0;
    for (const d of diffs) {
      const a = d.actual;
      if (!a) continue;
      if (d.actualMinutes === null) { noTime++; continue; }
      total += d.actualMinutes;
      const id = resolveCategoryId(a.category, a.title, categories);
      m.set(id, (m.get(id) ?? 0) + d.actualMinutes);
    }
    const byCategory = [...m.entries()]
      .map(([id, minutes]) => ({ id, name: getCategoryName(id, categories), minutes }))
      .sort((a, b) => b.minutes - a.minutes);
    return { total, noTime, byCategory };
  }, [diffs, categories]);

  return (
    <section className="rounded-card border border-line bg-white p-4">
      <h2 className="mb-3 font-display text-sm font-bold text-ink/70">本日の実績</h2>
      {diffs.length === 0 ? (
        <p className="rounded-lg bg-paper px-3 py-6 text-center text-xs text-ink/40">
          実績を記録すると、ここに合計時間とカテゴリ別の内訳が出ます
        </p>
      ) : (
        <>
          <div className="mb-3 rounded-lg bg-actual/10 px-3 py-3 text-center">
            <p className="text-lg font-bold text-actual">{formatMinutes(total)}</p>
            <p className="text-[10px] text-ink/50">
              実績の合計（{diffs.length}件{noTime > 0 ? `／時間未入力 ${noTime}件` : ""}）
            </p>
          </div>
          <ul className="space-y-1.5">
            {byCategory.map((c) => (
              <li key={c.id} className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-sm">
                <span className="truncate text-ink/80">{c.name}</span>
                <span className="shrink-0 text-xs font-semibold text-ink/60">{formatMinutes(c.minutes)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function CompareSummary({ diffs }: { diffs: TaskDiff[] }) {
  const stats = useMemo(() => {
    const withBoth = diffs.filter((d) => d.diffMinutes !== null);
    const totalEstimated = withBoth.reduce(
      (sum, d) => sum + (d.task?.estimated_minutes ?? 0),
      0
    );
    const totalOver = withBoth.reduce((sum, d) => sum + Math.max(0, d.diffMinutes ?? 0), 0);
    const totalUnder = withBoth.reduce((sum, d) => sum + Math.min(0, d.diffMinutes ?? 0), 0);
    const completedCount = diffs.filter((d) => d.task?.is_completed).length;
    const achievementRate =
      diffs.filter((d) => d.task).length > 0
        ? Math.round((completedCount / diffs.filter((d) => d.task).length) * 100)
        : 0;

    return { totalOver, totalUnder, achievementRate, comparedCount: withBoth.length };
  }, [diffs]);

  return (
    <section className="rounded-card border border-line bg-white p-4">
      <h2 className="mb-3 font-display text-sm font-bold text-ink/70">本日の集計</h2>

      <div className="mb-4 grid grid-cols-3 gap-2 text-center">
        <div className="rounded-lg bg-paper px-2 py-3">
          <p className="text-lg font-bold text-plan">{stats.achievementRate}%</p>
          <p className="text-[10px] text-ink/50">達成率</p>
        </div>
        <div className="rounded-lg bg-over/10 px-2 py-3">
          <p className="text-lg font-bold text-over">+{formatMinutes(stats.totalOver)}</p>
          <p className="text-[10px] text-ink/50">超過合計</p>
        </div>
        <div className="rounded-lg bg-under/10 px-2 py-3">
          <p className="text-lg font-bold text-under">{formatMinutes(stats.totalUnder)}</p>
          <p className="text-[10px] text-ink/50">短縮合計</p>
        </div>
      </div>

      <ul className="scrollbar-thin max-h-72 space-y-1.5 overflow-y-auto overscroll-contain pr-0.5">
        {diffs.length === 0 && (
          <li className="rounded-lg bg-paper px-3 py-6 text-center text-xs text-ink/40">
            予定と実績が揃うとここに差分が出ます
          </li>
        )}
        {diffs.map((d, i) => {
          const label = d.task?.title ?? d.actual?.title ?? "";
          const diff = d.diffMinutes;
          const unrecorded = !!d.task && d.actuals.length === 0;
          const unlinked = !d.task; // 予定に紐づかない実績（バッジは付けず、実績の時間だけ表示）
          return (
            <li
              key={d.task?.id ?? d.actual?.id ?? i}
              className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-sm"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="truncate text-ink/80">{label}</span>
              </span>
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
    </section>
  );
}
