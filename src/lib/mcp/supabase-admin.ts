import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// service_role キーを使う管理クライアント。RLS をバイパスするため、
// 呼び出し側は **必ず user_id で絞り込む**こと（server.ts のクエリはすべて .eq("user_id", userId)）。
// サーバー側専用。NEXT_PUBLIC_ を付けない。
let cached: SupabaseClient | null = null;

export function getSupabaseAdmin(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  cached ??= createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return cached;
}
