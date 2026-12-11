"use client";

import { DURATION_PRESETS } from "@/lib/time-helpers";
import { cn } from "@/lib/utils";

/** 15分・30分…のワンタップ入力ボタン。押した結果の反映先は呼び出し側（applyDuration）で決める */
export default function DurationChips({
  onPick,
  onNow,
  nowLabel = "いま",
  tone = "actual",
  tabIndex = 0
}: {
  onPick: (minutes: number) => void;
  onNow?: () => void; // 「いま」ボタン（現在時刻を入れる）。無ければ表示しない
  nowLabel?: string;
  tone?: "plan" | "actual";
  tabIndex?: number;
}) {
  const cls = tone === "plan" ? "border-plan/30 text-plan hover:bg-plan/10" : "border-actual/30 text-actual hover:bg-actual/10";
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="時間をワンタップで入力">
      {DURATION_PRESETS.map((d) => (
        <button
          key={d.minutes}
          type="button"
          tabIndex={tabIndex}
          onClick={() => onPick(d.minutes)}
          className={cn("min-h-[30px] rounded-full border px-2.5 py-1 text-[11px] font-semibold transition", cls)}
        >
          {d.label}
        </button>
      ))}
      {onNow && (
        <button
          type="button"
          tabIndex={tabIndex}
          onClick={onNow}
          className="min-h-[30px] rounded-full border border-dashed border-line px-2.5 py-1 text-[11px] text-ink/50 hover:bg-paper"
        >
          {nowLabel}
        </button>
      )}
    </div>
  );
}
