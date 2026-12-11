"use client";

import { useMemo, useState } from "react";
import { ClipboardList } from "lucide-react";
import EditSheet from "@/components/ui/edit-sheet";
import { parseScheduleText } from "@/lib/schedule-text";
import { classifyTitle, OTHER_CATEGORY_ID, type CategoryDef } from "@/lib/categories";
import { cn, computeMinutesFromRange, formatMinutes } from "@/lib/utils";
import type { Task } from "@/types/database";

export type BulkRow = {
  key: number;
  include: boolean;
  title: string;
  categoryId: string;
  date: string;
  start_time: string | null;
  end_time: string | null;
  minutes: number | null;
  taskId: string | null; // 実績のとき、紐づける予定（既定は紐づけなし）
  warnings: string[];
  error: string | null;
};

export type BulkMode = "plan" | "actual";

const cell = "rounded-md border border-line bg-paper px-1.5 py-1 text-xs outline-none";

/** 複数行のテキストを読み取り、確認してから予定／実績としてまとめて登録する */
export default function BulkImportDialog({
  categories,
  currentDate,
  tasks,
  onRegister
}: {
  categories: CategoryDef[];
  currentDate: string; // 表示中の日（日付行が無いときの登録先）
  tasks: Task[]; // 表示中の日の予定（実績を紐づける候補）
  onRegister: (mode: BulkMode, rows: BulkRow[]) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<BulkMode>("plan");
  const [text, setText] = useState("");
  const [rows, setRows] = useState<BulkRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parse = () => {
    const parsed = parseScheduleText(text, currentDate).map<BulkRow>((p, i) => ({
      key: i,
      include: !p.error,
      title: p.title,
      categoryId: classifyTitle(p.title, categories) ?? OTHER_CATEGORY_ID,
      date: p.date,
      start_time: p.start_time,
      end_time: p.end_time,
      minutes: p.minutes,
      taskId: null, // 勝手に紐づけない
      warnings: p.warnings,
      error: p.error
    }));
    setRows(parsed);
    setError(parsed.length === 0 ? "読み取れる行がありません" : null);
  };

  const patch = (key: number, p: Partial<BulkRow>) =>
    setRows((r) => r && r.map((x) => (x.key === key ? { ...x, ...p } : x)));

  const targets = useMemo(() => (rows ?? []).filter((r) => r.include && !r.error && r.title.trim()), [rows]);
  const noTimeCount = targets.filter((r) => r.minutes === null).length;

  const register = async () => {
    if (targets.length === 0) return;
    setBusy(true);
    setError(null);
    const ok = await onRegister(mode, targets);
    setBusy(false);
    if (ok) {
      setOpen(false);
      setText("");
      setRows(null);
    } else setError("一部の登録に失敗しました。画面を確認して、もう一度お試しください。");
  };

  const modeLabel = mode === "plan" ? "予定" : "実績";

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex items-center gap-1 rounded-full border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink/70 hover:bg-paper"
      >
        <ClipboardList size={13} /> 一括登録
      </button>
      <EditSheet open={open} title="テキストから一括登録" onClose={() => setOpen(false)}>
        <div className="space-y-3">
          <div className="flex items-center gap-1 rounded-full bg-paper p-0.5 text-xs font-semibold" role="group" aria-label="登録の種類">
            {(["plan", "actual"] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => setMode(m)}
                className={cn("flex-1 rounded-full px-3 py-1.5", mode === m ? (m === "plan" ? "bg-plan text-white" : "bg-actual text-white") : "text-ink/50")}
              >
                {m === "plan" ? "予定として一括登録" : "実績として一括登録"}
              </button>
            ))}
          </div>

          <label className="block text-xs text-ink/50">
            1行に1件。例: 「16:00~17:30 勉強」「16時〜17時半 イラスト制作」「30分 散歩」。「12/11」だけの行で以降の日付が切り替わります（なければ表示中の日）。
            <textarea
              data-autofocus
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setRows(null);
              }}
              rows={6}
              placeholder={"16:00~17:30 勉強\n18:00〜19:00 イラスト制作\n12/11\n9:00-10:30 講義"}
              className="mt-1 w-full rounded-md border border-line bg-paper px-2 py-1.5 text-sm text-ink outline-none focus:border-plan"
            />
          </label>
          <button type="button" onClick={parse} disabled={!text.trim()} className="rounded-full bg-ink px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-40">
            読み取る
          </button>

          {rows && rows.length > 0 && (
            <div className="space-y-2">
              <p className="text-[11px] text-ink/50">
                内容を確認して、必要なら直してから登録してください。チェックを外した行・エラーの行は登録されません。
              </p>
              <ul className="space-y-2">
                {rows.map((r) => (
                  <li key={r.key} className={cn("rounded-lg border p-2", r.error ? "border-over/40 bg-over/5" : "border-line")}>
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={r.include && !r.error}
                        disabled={!!r.error}
                        onChange={(e) => patch(r.key, { include: e.target.checked })}
                        aria-label="登録する"
                      />
                      <input
                        value={r.title}
                        onChange={(e) => patch(r.key, { title: e.target.value, categoryId: classifyTitle(e.target.value, categories) ?? r.categoryId })}
                        className={`${cell} min-w-0 flex-1 text-sm`}
                        aria-label="タイトル"
                      />
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 pl-6">
                      <input type="date" value={r.date} onChange={(e) => e.target.value && patch(r.key, { date: e.target.value })} className={cell} aria-label="日付" />
                      <input type="time" value={r.start_time ?? ""} onChange={(e) => patch(r.key, { start_time: e.target.value || null })} className={cell} aria-label="開始" />
                      <span className="text-xs text-ink/40">〜</span>
                      <input type="time" value={r.end_time ?? ""} onChange={(e) => patch(r.key, { end_time: e.target.value || null })} className={cell} aria-label="終了" />
                      <select value={r.categoryId} onChange={(e) => patch(r.key, { categoryId: e.target.value })} className={`${cell} max-w-[8rem] truncate`} aria-label="カテゴリ">
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                      {mode === "actual" && r.date === currentDate && tasks.length > 0 && (
                        <select value={r.taskId ?? ""} onChange={(e) => patch(r.key, { taskId: e.target.value || null })} className={`${cell} max-w-[10rem] truncate`} aria-label="この予定に紐づける">
                          <option value="">紐づけなし</option>
                          {tasks.map((t) => (
                            <option key={t.id} value={t.id}>この予定に紐づける: {t.title}</option>
                          ))}
                        </select>
                      )}
                    </div>
                    <p className="mt-1 pl-6 text-[11px] text-ink/40">
                      {r.start_time && r.end_time ? `${formatMinutes(computeFromRow(r))}` : r.minutes !== null ? `所要 ${formatMinutes(r.minutes)}` : "時間なし"}
                      {r.warnings.length > 0 && <span className="ml-2 text-over">⚠ {r.warnings.join(" / ")}</span>}
                      {r.error && <span className="ml-2 text-over">× {r.error}</span>}
                    </p>
                  </li>
                ))}
              </ul>
              {mode === "actual" && noTimeCount > 0 && (
                <p className="text-[11px] text-over">時間が無い {noTimeCount}件は「時間未入力」の実績として登録されます（集計には含まれません）。</p>
              )}
            </div>
          )}

          {error && <p role="alert" className="text-xs text-over">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="rounded-full bg-ink/10 px-4 py-1.5 text-xs font-semibold text-ink/60">
              閉じる
            </button>
            <button
              type="button"
              onClick={register}
              disabled={busy || targets.length === 0}
              className={cn("rounded-full px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-40", mode === "plan" ? "bg-plan" : "bg-actual")}
            >
              {busy ? "登録中…" : `${targets.length}件を${modeLabel}として登録`}
            </button>
          </div>
        </div>
      </EditSheet>
    </>
  );
}

function computeFromRow(r: BulkRow): number | null {
  return computeMinutesFromRange(r.start_time, r.end_time);
}
