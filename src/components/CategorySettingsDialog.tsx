"use client";

import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import EditSheet from "@/components/ui/edit-sheet";
import {
  DEFAULT_SETTINGS,
  OTHER_CATEGORY_ID,
  newCategoryId,
  sanitizeSettings,
  type UserSettings
} from "@/lib/categories";

const inputCls = "rounded-md border border-line bg-paper px-2 py-1.5 text-sm outline-none focus:border-plan";

/** カテゴリ名・キーワードを自分で作成・編集・削除する。プリセットはUIでは扱わないが、保存データ（MCP互換）はそのまま保持する。 */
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
  const [saving, setSaving] = useState(false);
  const [resetCount, setResetCount] = useState(0); // 「初期設定に戻す」でキーワード欄を作り直すため
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setDraft(settings);
      setError(null);
    }
    // 開いたときだけ現在の設定から編集用の下書きを作る
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const setCat = (id: string, patch: Partial<UserSettings["categories"][number]>) =>
    setDraft((d) => ({ ...d, categories: d.categories.map((c) => (c.id === id ? { ...c, ...patch } : c)) }));

  const removeCat = (id: string) =>
    setDraft((d) => ({
      ...d,
      categories: d.categories.filter((c) => c.id !== id)
      // presets は保存時に sanitizeSettings が「その他」へ寄せる（データは消さない）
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
    <EditSheet open={open} title="カテゴリ設定" onClose={onClose}>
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


        {error && <p role="alert" className="text-xs text-over">{error}</p>}
        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={() => {
              if (window.confirm("カテゴリを初期の内容に戻します（保存するまで確定しません）。よろしいですか？")) { setDraft((d) => ({ ...d, categories: DEFAULT_SETTINGS.categories })); setResetCount((n) => n + 1); }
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
