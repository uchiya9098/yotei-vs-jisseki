// カテゴリとプリセット（よくやる行動）。名前・キーワード・プリセットはユーザーが自分で編集できる。
// 既定値はここに持ち、ユーザーが編集して保存した内容（user_settings）があればそちらを使う。
// 行（予定・実績）にはカテゴリの id を保存する。名前を変えても過去データの紐づきは保たれる。

export type CategoryDef = { id: string; name: string; keywords: string[] };
export type PresetDef = { id: string; title: string; categoryId: string };
export type UserSettings = { categories: CategoryDef[]; presets: PresetDef[] };

export const OTHER_CATEGORY_ID = "other";
export const CREATIVE_CATEGORY_ID = "creative";

export const DEFAULT_CATEGORIES: CategoryDef[] = [
  { id: "study", name: "学業", keywords: ["講義", "授業", "ゼミ", "課題", "資料作成", "レポート", "章まとめ", "小テスト", "試験", "テスト対策", "勉強"] },
  { id: "job_hunt", name: "就活", keywords: ["面接", "就活", "企業調べ", "企業研究", "先行研究", "エントリーシート", "インターン", "説明会"] },
  { id: CREATIVE_CATEGORY_ID, name: "創作", keywords: ["イラスト", "色塗り", "練習", "アプリ改良", "アプリ", "改良", "開発", "制作", "お絵描き", "作画"] },
  { id: "activity", name: "活動・予定", keywords: ["イベント", "サークル", "買い物", "事務", "手続き", "予約", "打ち合わせ"] },
  { id: "life", name: "生活・リフレッシュ", keywords: ["散歩", "食事", "身支度", "風呂", "睡眠", "掃除", "洗濯", "料理", "ランチ", "休憩"] },
  { id: "leisure", name: "娯楽・息抜き", keywords: ["youtube", "アニメ", "映画", "ゲーム", "漫画", "マンガ", "ランクマ", "周回", "視聴", "動画", "netflix"] },
  { id: OTHER_CATEGORY_ID, name: "その他", keywords: [] }
];

export const DEFAULT_PRESETS: PresetDef[] = [
  ["講義", "study"], ["ゼミ", "study"], ["課題・資料作成", "study"], ["章まとめ", "study"], ["小テスト・試験対策", "study"],
  ["面接準備", "job_hunt"], ["面接練習", "job_hunt"], ["面接本番", "job_hunt"], ["先行研究・企業調べ", "job_hunt"],
  ["イラスト練習", CREATIVE_CATEGORY_ID], ["イラスト制作・色塗り", CREATIVE_CATEGORY_ID], ["アプリ改良", CREATIVE_CATEGORY_ID],
  ["イベント・サークル作業", "activity"], ["買い物・事務作業", "activity"],
  ["散歩", "life"], ["食事・身支度", "life"],
  ["YouTube", "leisure"], ["アニメ・映画", "leisure"], ["ゲーム", "leisure"], ["漫画", "leisure"]
].map(([title, categoryId], i) => ({ id: `p_default_${i}`, title, categoryId }));

export const DEFAULT_SETTINGS: UserSettings = { categories: DEFAULT_CATEGORIES, presets: DEFAULT_PRESETS };

function randomSuffix() {
  return Math.random().toString(36).slice(2, 10);
}
export const newCategoryId = () => `c_${randomSuffix()}`;
export const newPresetId = () => `p_${randomSuffix()}`;

/** 照合用の正規化（全角/半角・大文字小文字をそろえる） */
export function normalizeForMatch(s: string): string {
  return s.normalize("NFKC").toLowerCase().trim();
}

/**
 * タイトルのキーワードからカテゴリを判定する。一致したキーワードのうち最も長いものを採用し、
 * 同じ長さなら並び順が先のカテゴリ。どれにも当てはまらなければ null（= 判定できない）。
 */
export function classifyTitle(title: string, categories: CategoryDef[]): string | null {
  const t = normalizeForMatch(title);
  if (!t) return null;
  let best: { id: string; len: number } | null = null;
  for (const c of categories) {
    for (const raw of c.keywords) {
      const k = normalizeForMatch(raw);
      if (!k || !t.includes(k)) continue;
      if (!best || k.length > best.len) best = { id: c.id, len: k.length };
    }
  }
  return best?.id ?? null;
}

/** 行に保存されたカテゴリがあればそれを、無い・削除済みならタイトルから判定、どれでもなければ「その他」 */
export function resolveCategoryId(
  stored: string | null | undefined,
  title: string,
  categories: CategoryDef[]
): string {
  if (stored && categories.some((c) => c.id === stored)) return stored;
  return classifyTitle(title, categories) ?? OTHER_CATEGORY_ID;
}

export function getCategoryName(id: string, categories: CategoryDef[]): string {
  return categories.find((c) => c.id === id)?.name ?? "その他";
}

/** 保存データ（信頼できない形）から、安全な設定を作る。「その他」は必ず残す。 */
export function sanitizeSettings(raw: unknown): UserSettings {
  const r = (raw ?? {}) as { categories?: unknown; presets?: unknown };
  const cats: CategoryDef[] = [];
  if (Array.isArray(r.categories)) {
    for (const c of r.categories) {
      const o = c as Partial<CategoryDef>;
      const name = typeof o?.name === "string" ? o.name.trim().slice(0, 20) : "";
      if (!name || typeof o.id !== "string" || !o.id || cats.some((x) => x.id === o.id)) continue;
      const keywords = Array.isArray(o.keywords)
        ? o.keywords.filter((k): k is string => typeof k === "string" && !!k.trim()).map((k) => k.trim().slice(0, 30)).slice(0, 50)
        : [];
      cats.push({ id: o.id, name, keywords });
    }
  }
  const hasAny = cats.length > 0;
  const categories = hasAny ? cats : DEFAULT_CATEGORIES;
  if (!categories.some((c) => c.id === OTHER_CATEGORY_ID)) {
    categories.push({ id: OTHER_CATEGORY_ID, name: "その他", keywords: [] });
  }

  let presets: PresetDef[] = [];
  if (Array.isArray(r.presets)) {
    for (const p of r.presets) {
      const o = p as Partial<PresetDef>;
      const title = typeof o?.title === "string" ? o.title.trim().slice(0, 50) : "";
      if (!title || typeof o.id !== "string" || !o.id || presets.some((x) => x.id === o.id)) continue;
      const categoryId = categories.some((c) => c.id === o.categoryId) ? (o.categoryId as string) : OTHER_CATEGORY_ID;
      presets.push({ id: o.id, title, categoryId });
    }
  } else {
    presets = DEFAULT_PRESETS;
  }
  return { categories, presets };
}
