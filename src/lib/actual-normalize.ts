import { withReasons } from "@/lib/variance-reasons";

/**
 * 保存データの実績行を、アプリが期待する形に揃える。
 * - variance_reasons が無い既存データ → 理由未選択 []
 * - time_confirmed が無い／true 以外の既存データ → 未確認（false）。既存の時間は変更しない。
 * - category が無い既存データ → null（表示・集計のときだけタイトルから判定。保存はしない）。
 */
export function normalizeActual<T extends object>(
  row: T
): T & { variance_reasons: string[]; time_confirmed: boolean; category: string | null } {
  const r = withReasons(row);
  const c = (row as { category?: unknown }).category;
  return {
    ...r,
    time_confirmed: (row as { time_confirmed?: unknown }).time_confirmed === true,
    category: typeof c === "string" && c ? c : null
  };
}

/** 予定の行を、アプリが期待する形に揃える（category が無い既存データは null = タイトルから判定） */
export function normalizeTask<T extends object>(row: T): T & { category: string | null } {
  const c = (row as { category?: unknown }).category;
  return { ...row, category: typeof c === "string" && c ? c : null };
}
