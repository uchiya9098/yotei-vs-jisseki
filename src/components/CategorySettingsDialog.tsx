"use client";

import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import EditSheet from "@/components/ui/edit-sheet";
import {
  DEFAULT_SETTINGS,
  OTHER_CATEGORY_ID,
  newCategoryId,
  newPresetId,
  sanitizeSettings,
  type UserSettings
} from "@/lib/categories";

const inputCls = "rounded-md border border-line bg-paper px-2 py-1.5 text-sm outline-none focus:border-plan";

/** カテゴリ名・キーワード・プリセット（よくやる行動）を自分で作成・編集・削除する */
export default function CategorySettingsDialog({
  open,
  settings,
  onClose,
  onSave
}: {
  open: boolean;
  settings: UserSettings;
  onClose: () => void;
  onSave: (s: UserSettings) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<UserSettings>(settings);
  const [newPreset, setNewPreset] = useState({ title: "", categoryId: settings.categories[0]?.id ?? OTHER_CATEGORY_ID });
  const [saving, setSaving] = useState(false);
  const [resetCount, setResetCount] = useState(0); // 「初期設定に戻す」でキーワード欄を作り直すため
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setDraft(settings);
      setNewPreset({ title: "", categoryId: settings.categories[0]?.id ?? OTHER_CATEGORY_ID });
      setError(null);
    }
    // 開いたときだけ現在の設定から編集用の下書きを作る
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const setCat = (id: string, patch: Partial<UserSettings["categories"][number]>) =>
    setDraft((d) => ({ ...d, categories: d.categories.map((c) => (c.id === id ? { ...c, ...patch } : c)) }));

  const removeCat = (id: string) =>
    setDraft((d) => ({
      categories: d.categories.filter((c) => c.id !== id),
      // そのカテゴリのプリセットは「その他」へ移す（プリセットは消さない）
      presets: d.presets.map((p) => (p.categoryId === id ? { ...p, categoryId: OTHER_CATEGORY_ID } : p))
    }));

  const save = async () => {
    const clean = sanitizeSettings(draft);
    if (clean.categories.length !== draft.categories.length) {
      setError("名前が空のカテゴリがあります。名前を入れるか削除してください。");
      return;
    }
    setSaving(true);
    const ok = await onSave(clean);
    setSaving(false);
    if (ok) onClose();
    else setError("保存に失敗しました。時間をおいてもう一度お試しください。");
  };

  return (
    <EditSheet open={open} title="カテゴリ・よくやる行動の設定" onClose={onClose}>
      <div className="space-y-5">
        <section>
          <h3 className="mb-1 text-xs font-bold text-ink/60">カテゴリ</h3>
          <p className="mb-2 text-[11px] text-ink/40">
            キーワード（カンマ区切り）を含む名前の予定・実績に、このカテゴリが自動で付きます。「その他」は削除できません。
          </p>
          <ul className="space-y-2">
            {draft.categories.map((c) => (
              <li key={`${c.id}-${resetCount}`} className="rounded-lg border border-line p-2">
                <div className="flex items-center gap-2">
                  <input
                    value={c.name}
                    maxLength={20}
                    aria-label="カテゴリ名"
                    onChange={(e) => setCat(c.id, { name: e.target.value })}
                    className={`${inputCls} flex-1 font-semibold`}
                  />
                  {c.id !== OTHER_CATEGORY_ID && (
                    <button type="button" onClick={() => removeCat(c.id)} aria-label={`${c.name}を削除`} className="rounded-full p-1.5 text-ink/30 hover:text-over">
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
                {c.id !== OTHER_CATEGORY_ID && (
                  <input
                    defaultValue={c.keywords.join(", ")}
                    aria-label="自動判定のキーワード"
                    placeholder="キーワード（例: イラスト, 色塗り）"
                    onBlur={(e) =>
                      setCat(c.id, { keywords: e.target.value.split(/[,、，\n]/).map((k) => k.trim()).filter(Boolean) })
                    }
                    className={`${inputCls} mt-1.5 w-full text-xs`}
                  />
                )}
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() =>
              setDraft((d) => {
                const other = d.categories.filter((c) => c.id !== OTHER_CATEGORY_ID);
                const rest = d.categories.filter((c) => c.id === OTHER_CATEGORY_ID);
                return { ...d, categories: [...other, { id: newCategoryId(), name: "新しいカテゴリ", keywords: [] }, ...rest] };
              })
            }
            className="mt-2 flex items-center gap-1 text-xs font-semibold text-plan"
          >
            <Plus size={13} /> カテゴリを追加
          </button>
        </section>

        <section>
          <h3 className="mb-2 text-xs font-bold text-ink/60">よくやる行動（プリセット）</h3>
          <ul className="space-y-1.5">
            {draft.presets.map((p) => (
              <li key={p.id} className="flex items-center gap-1.5">
                <input
                  value={p.title}
                  maxLength={50}
                  aria-label="プリセット名"
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, presets: d.presets.map((x) => (x.id === p.id ? { ...x, title: e.target.value } : x)) }))
                  }
                  className={`${inputCls} min-w-0 flex-1`}
                />
                <select
                  value={p.categoryId}
                  aria-label="カテゴリ"
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, presets: d.presets.map((x) => (x.id === p.id ? { ...x, categoryId: e.target.value } : x)) }))
                  }
                  className={`${inputCls} max-w-[8rem] truncate text-xs`}
                >
                  {draft.categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
                <button type="button" onClick={() => setDraft((d) => ({ ...d, presets: d.presets.filter((x) => x.id !== p.id) }))} aria-label={`${p.title}を削除`} className="rounded-full p-1.5 text-ink/30 hover:text-over">
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex items-center gap-1.5">
            <input
              value={newPreset.title}
              placeholder="新しいプリセット名"
              onChange={(e) => setNewPreset((n) => ({ ...n, title: e.target.value }))}
              className={`${inputCls} min-w-0 flex-1`}
            />
            <select
              value={newPreset.categoryId}
              aria-label="カテゴリ"
              onChange={(e) => setNewPreset((n) => ({ ...n, categoryId: e.target.value }))}
              className={`${inputCls} max-w-[8rem] truncate text-xs`}
            >
              {draft.categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <button
              type="button"
              disabled={!newPreset.title.trim()}
              onClick={() => {
                setDraft((d) => ({ ...d, presets: [...d.presets, { id: newPresetId(), title: newPreset.title.trim(), categoryId: newPreset.categoryId }] }));
                setNewPreset((n) => ({ ...n, title: "" }));
              }}
              className="rounded-full bg-plan px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
            >
              追加
            </button>
          </div>
        </section>

        {error && <p role="alert" className="text-xs text-over">{error}</p>}
        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={() => {
              if (window.confirm("カテゴリとプリセットを初期の内容に戻します（保存するまで確定しません）。よろしいですか？")) { setDraft(DEFAULT_SETTINGS); setResetCount((n) => n + 1); }
            }}
            className="text-[11px] text-ink/40 underline"
          >
            初期設定に戻す
          </button>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="rounded-full bg-ink/10 px-4 py-1.5 text-xs font-semibold text-ink/60">
              キャンセル
            </button>
            <button type="button" onClick={save} disabled={saving} className="rounded-full bg-plan px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
              {saving ? "保存中…" : "保存"}
            </button>
          </div>
        </div>
      </div>
    </EditSheet>
  );
}
