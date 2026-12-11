"use client";

import { useEffect, useMemo, useState } from "react";
import { Palette } from "lucide-react";
import EditSheet from "@/components/ui/edit-sheet";
import type { ActualLog, Task } from "@/types/database";
import type { CategoryDef } from "@/lib/categories";
import { computeIllustrationStats } from "@/lib/activity-stats";
import { formatMinutes, toDateKey } from "@/lib/utils";

type History = { tasks: Task[]; actuals: ActualLog[] };

/** イラスト（創作カテゴリ／タイトルに「イラスト」）に使った時間の集計。時間を確認済みの実績だけを数える */
export default function IllustrationStatsDialog({
  categories,
  loadHistory
}: {
  categories: CategoryDef[];
  loadHistory: (since: string | null) => Promise<History>;
}) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<History | null>(null);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setData(null);
    loadHistory(null).then((h) => alive && setData(h));
    return () => {
      alive = false;
    };
  }, [open, loadHistory]);

  const stats = useMemo(
    () => (data ? computeIllustrationStats(data.actuals, categories, toDateKey(new Date())) : null),
    [data, categories]
  );
  const maxWeek = Math.max(1, ...(stats?.weekly.map((w) => w.minutes) ?? [1]));

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex items-center gap-1 rounded-full border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink/70 hover:bg-paper"
      >
        <Palette size={13} /> イラスト集計
      </button>
      <EditSheet open={open} title="イラストの時間" onClose={() => setOpen(false)}>
        {!stats ? (
          <p className="py-6 text-center text-xs text-ink/40">読み込み中…</p>
        ) : (
          <div className="space-y-4">
            <div className="rounded-lg bg-actual/10 px-3 py-3 text-center">
              <p className="text-2xl font-bold text-actual">{formatMinutes(stats.total)}</p>
              <p className="text-[11px] text-ink/50">
                累計（{stats.sessions}回{stats.firstDate ? ` / ${stats.firstDate} 以降` : ""}）
              </p>
            </div>
            <dl className="grid grid-cols-2 gap-2 text-center text-xs">
              {[
                ["今週", stats.thisWeek],
                ["先週", stats.lastWeek],
                ["今月", stats.thisMonth],
                ["先月", stats.lastMonth]
              ].map(([label, v]) => (
                <div key={label as string} className="rounded-lg border border-line px-2 py-2">
                  <dt className="text-[10px] text-ink/50">{label}</dt>
                  <dd className="text-sm font-semibold text-ink">{formatMinutes(v as number)}</dd>
                </div>
              ))}
            </dl>
            <section>
              <h3 className="mb-1 text-xs font-bold text-ink/60">直近8週（週ごとの合計）</h3>
              <ul className="space-y-1">
                {stats.weekly.map((w) => (
                  <li key={w.weekStart} className="flex items-center gap-2 text-[11px] text-ink/60">
                    <span className="w-12 shrink-0">{w.weekStart.slice(5).replace("-", "/")}〜</span>
                    <span className="h-2 flex-1 overflow-hidden rounded-full bg-paper">
                      <span className="block h-full rounded-full bg-actual" style={{ width: `${(w.minutes / maxWeek) * 100}%` }} />
                    </span>
                    <span className="w-16 shrink-0 text-right">{formatMinutes(w.minutes)}</span>
                  </li>
                ))}
              </ul>
            </section>
            {stats.topTitles.length > 0 && (
              <section>
                <h3 className="mb-1 text-xs font-bold text-ink/60">内訳（タイトル別・上位）</h3>
                <ul className="space-y-1 text-xs">
                  {stats.topTitles.map((t) => (
                    <li key={t.title} className="flex justify-between gap-2 rounded-lg border border-line px-3 py-1.5">
                      <span className="truncate">{t.title}</span>
                      <span className="shrink-0 text-ink/60">{formatMinutes(t.minutes)}（{t.count}回）</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <p className="text-[11px] text-ink/40">
              対象は、カテゴリが「創作」の実績、またはカテゴリ名・タイトルに「イラスト」を含む実績です。時間を本人が入力・確認したものだけを集計しています
              {stats.excludedUnconfirmed > 0 ? `（時間が未確認のため含めていない実績: ${stats.excludedUnconfirmed}件。実績の「確認済みにする」で含められます）` : ""}。
            </p>
          </div>
        )}
      </EditSheet>
    </>
  );
}
