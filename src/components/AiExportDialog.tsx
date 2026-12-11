"use client";

import { useEffect, useMemo, useState } from "react";
import { Bot, Copy, Download } from "lucide-react";
import EditSheet from "@/components/ui/edit-sheet";
import type { ActualLog, Task } from "@/types/database";
import type { CategoryDef } from "@/lib/categories";
import { buildAiExportMarkdown } from "@/lib/ai-export";
import { addDays, cn, parseDateKey, toDateKey } from "@/lib/utils";

type History = { tasks: Task[]; actuals: ActualLog[] };
const PERIODS = [30, 60, 90] as const;

/** AIにスケジュール案を作ってもらうための、実績データ＋依頼文のコピー／ダウンロード */
export default function AiExportDialog({
  categories,
  loadHistory
}: {
  categories: CategoryDef[];
  loadHistory: (since: string | null) => Promise<History>;
}) {
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState<number>(30);
  const [constraints, setConstraints] = useState("");
  const [target, setTarget] = useState(() => toDateKey(addDays(new Date(), 1)));
  const [data, setData] = useState<History | null>(null);
  const [copied, setCopied] = useState<"ok" | "ng" | null>(null);

  const today = toDateKey(new Date());
  const from = toDateKey(addDays(parseDateKey(today), -days));

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setData(null);
    loadHistory(from).then((h) => alive && setData(h));
    return () => {
      alive = false;
    };
  }, [open, from, loadHistory]);

  const md = useMemo(
    () =>
      data
        ? buildAiExportMarkdown({
            tasks: data.tasks,
            actuals: data.actuals,
            categories,
            fromDate: from,
            toDate: today,
            todayKey: today,
            targetDate: target,
            constraints
          })
        : "",
    [data, categories, from, today, target, constraints]
  );

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(md);
      setCopied("ok");
    } catch {
      setCopied("ng");
    }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([md], { type: "text/markdown;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `ai-schedule-data-${today}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex items-center gap-1 rounded-full border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink/70 hover:bg-paper"
      >
        <Bot size={13} /> AI用データ出力
      </button>
      <EditSheet open={open} title="AIにスケジュールを作ってもらう" onClose={() => setOpen(false)}>
        <div className="space-y-3">
          <p className="text-[11px] text-ink/50">
            実績の集計とお願い文をまとめます。コピーしてお使いのAIに貼り付け、返ってきた
            「HH:MM~HH:MM タスク名」の行を「一括登録」→「予定として一括登録」に貼り付けると予定にできます。
          </p>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-ink/50">集計期間</span>
            {PERIODS.map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={days === d}
                onClick={() => setDays(d)}
                className={cn("rounded-full border px-3 py-1", days === d ? "border-plan bg-plan/10 font-semibold text-plan" : "border-line text-ink/50")}
              >
                直近{d}日
              </button>
            ))}
            <label className="ml-auto flex items-center gap-1 text-ink/50">
              作りたい日
              <input type="date" value={target} onChange={(e) => e.target.value && setTarget(e.target.value)} className="rounded-md border border-line bg-paper px-1.5 py-1" />
            </label>
          </div>
          <label className="block text-xs text-ink/50">
            条件（任意。例: 午前は講義、夜はイラスト2時間、23時には寝る）
            <textarea
              data-autofocus
              value={constraints}
              onChange={(e) => setConstraints(e.target.value)}
              rows={3}
              className="mt-1 w-full rounded-md border border-line bg-paper px-2 py-1.5 text-sm text-ink outline-none focus:border-plan"
            />
          </label>
          <textarea
            readOnly
            value={data ? md : "読み込み中…"}
            rows={12}
            aria-label="出力内容"
            className="w-full rounded-md border border-line bg-paper px-2 py-1.5 font-mono text-[11px] text-ink/80"
          />
          <div className="flex items-center justify-end gap-2">
            <span className="mr-auto text-[11px]" aria-live="polite">
              {copied === "ok" && <span className="text-plan">コピーしました</span>}
              {copied === "ng" && <span className="text-over">コピーできませんでした。上の欄を選択してコピーしてください</span>}
            </span>
            <button type="button" onClick={download} disabled={!data} className="flex items-center gap-1 rounded-full bg-ink/10 px-3 py-1.5 text-xs font-semibold text-ink/70 disabled:opacity-40">
              <Download size={13} /> .md で保存
            </button>
            <button type="button" onClick={copy} disabled={!data} className="flex items-center gap-1 rounded-full bg-plan px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">
              <Copy size={13} /> コピー
            </button>
          </div>
        </div>
      </EditSheet>
    </>
  );
}
