"use client";

import { useState } from "react";
import { Zap } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { PresetDef, UserSettings } from "@/lib/categories";
import { cn } from "@/lib/utils";

/** 「よくやる行動」をワンタップで予定／実績に追加。カテゴリはプリセットに紐づいたものが自動で付く */
export default function PresetPicker({
  settings,
  onAddPlan,
  onAddActual,
  onEdit
}: {
  settings: UserSettings;
  onAddPlan: (p: PresetDef) => Promise<void> | void;
  onAddActual: (p: PresetDef) => Promise<void> | void;
  onEdit: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<"plan" | "actual">("plan");
  const [last, setLast] = useState<string | null>(null);

  const groups = settings.categories
    .map((c) => ({ c, items: settings.presets.filter((p) => p.categoryId === c.id) }))
    .filter((g) => g.items.length > 0);

  const tap = async (p: PresetDef) => {
    if (target === "plan") await onAddPlan(p);
    else await onAddActual(p);
    setLast(`${target === "plan" ? "予定" : "実績"}に追加: ${p.title}`);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button className="flex items-center gap-1 rounded-full border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink/70 hover:bg-paper">
          <Zap size={13} /> よくやる行動
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="max-h-[70vh] w-[min(92vw,22rem)] overflow-y-auto">
        <div className="mb-2 flex items-center gap-1 rounded-full bg-paper p-0.5 text-xs font-semibold" role="group" aria-label="追加先">
          {(["plan", "actual"] as const).map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={target === t}
              onClick={() => setTarget(t)}
              className={cn(
                "flex-1 rounded-full px-3 py-1.5 transition",
                target === t ? (t === "plan" ? "bg-plan text-white" : "bg-actual text-white") : "text-ink/50"
              )}
            >
              {t === "plan" ? "予定に追加" : "実績に追加"}
            </button>
          ))}
        </div>
        {groups.length === 0 && <p className="py-4 text-center text-xs text-ink/40">プリセットがありません。編集から追加できます</p>}
        <div className="space-y-2.5">
          {groups.map(({ c, items }) => (
            <div key={c.id}>
              <p className="mb-1 text-[11px] font-semibold text-ink/50">{c.name}</p>
              <div className="flex flex-wrap gap-1.5">
                {items.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => tap(p)}
                    className="min-h-[32px] rounded-full border border-line bg-white px-3 py-1 text-xs text-ink/80 transition hover:bg-paper active:scale-95"
                  >
                    {p.title}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-3 flex items-center justify-between border-t border-line pt-2">
          <span className="text-[11px] text-plan" aria-live="polite">{last}</span>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onEdit();
            }}
            className="text-[11px] text-ink/50 underline"
          >
            カテゴリ・プリセットを編集
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
