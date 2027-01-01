"use client";

import { useMemo } from "react";
import type { ActualLog } from "@/types/database";
import { formatMinutes, getActualMinutes } from "@/lib/utils";
import { getCategoryName, resolveCategoryId, type CategoryDef } from "@/lib/categories";

// カテゴリ別の色（並び順で割り当て。カテゴリが増えても循環する）
const PALETTE = ["#4f7cac", "#e07a5f", "#81b29a", "#f2cc8f", "#9b7ebd", "#5aa9a0", "#c1666b", "#8a8d93"];

export function categoryColor(index: number): string {
  return PALETTE[index % PALETTE.length];
}

export type CategoryStat = { id: string; name: string; minutes: number; count: number; pct: number; color: string };

export function computeCategoryStats(actuals: ActualLog[], categories: CategoryDef[]): { stats: CategoryStat[]; total: number; noTime: number } {
  const m = new Map<string, { minutes: number; count: number }>();
  let total = 0;
  let noTime = 0;
  for (const a of actuals) {
    const min = getActualMinutes(a);
    if (min === null || min <= 0) { noTime++; continue; }
    const id = resolveCategoryId(a.category, a.title, categories);
    const cur = m.get(id) ?? { minutes: 0, count: 0 };
    cur.minutes += min;
    cur.count++;
    m.set(id, cur);
    total += min;
  }
  // カテゴリ設定の並び順で色を固定し、表示は時間の多い順
  const colorById = new Map(categories.map((c, i) => [c.id, categoryColor(i)]));
  const stats = [...m.entries()]
    .map(([id, v]) => ({
      id,
      name: getCategoryName(id, categories),
      minutes: v.minutes,
      count: v.count,
      pct: total > 0 ? (v.minutes / total) * 100 : 0,
      color: colorById.get(id) ?? categoryColor(categories.length)
    }))
    .sort((a, b) => b.minutes - a.minutes);
  return { stats, total, noTime };
}

/** カテゴリ別時間配分：積み上げバー＋割合付き一覧。一目で配分が分かる形。 */
export default function CategoryBreakdown({
  actuals,
  categories,
  title = "カテゴリ別 時間配分"
}: {
  actuals: ActualLog[];
  categories: CategoryDef[];
  title?: string;
}) {
  const { stats, total, noTime } = useMemo(() => computeCategoryStats(actuals, categories), [actuals, categories]);

  return (
    <section className="rounded-card border border-line bg-white p-4">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h2 className="font-display text-sm font-bold text-ink/70">{title}</h2>
        <p className="text-xs text-ink/50">
          合計 <span className="text-base font-bold text-ink">{formatMinutes(total)}</span>
          {noTime > 0 && <span className="ml-1 text-[10px] text-ink/40">（時間未入力 {noTime}件を除く）</span>}
        </p>
      </div>
      {stats.length === 0 ? (
        <p className="rounded-lg bg-paper px-3 py-6 text-center text-xs text-ink/40">
          実績を記録すると、ここにカテゴリ別の配分が出ます
        </p>
      ) : (
        <>
          {/* 積み上げバー */}
          <div className="flex h-4 w-full overflow-hidden rounded-full bg-paper" role="img" aria-label={stats.map((s) => `${s.name} ${s.pct.toFixed(0)}%`).join("、")}>
            {stats.map((s) => (
              <div key={s.id} style={{ width: `${s.pct}%`, backgroundColor: s.color }} title={`${s.name} ${formatMinutes(s.minutes)}（${s.pct.toFixed(1)}%）`} />
            ))}
          </div>
          <ul className="mt-3 space-y-1.5">
            {stats.map((s) => (
              <li key={s.id} className="flex items-center gap-2 text-sm">
                <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: s.color }} />
                <span className="min-w-0 flex-1 truncate text-ink/80">{s.name}</span>
                <span className="shrink-0 text-[11px] text-ink/40">{s.count}件</span>
                <span className="w-20 shrink-0 text-right font-semibold text-ink">{formatMinutes(s.minutes)}</span>
                <span className="w-12 shrink-0 text-right text-xs font-semibold" style={{ color: s.color }}>
                  {s.pct.toFixed(1)}%
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
