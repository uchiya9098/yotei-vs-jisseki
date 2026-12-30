// MCPエンドポイントの認証。
// APIキー → 操作対象の user_id を解決する関数 resolveUserId を分離してある。
// いまは「自分専用」: 環境変数 MUSE_MCP_API_KEY と一致したら OWNER_USER_ID を返す。
// 将来マルチユーザーにするときは、この関数の中身だけを
//   「キーのハッシュで Supabase の api_keys テーブルを検索 → user_id を返す」
// に差し替えればよい（route.ts / server.ts は変更不要）。

import { createHash, timingSafeEqual } from "node:crypto";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Authorization: Bearer <KEY> または x-api-key からキーを取り出す。無ければ null */
export function extractApiKey(req: Request): string | null {
  const auth = req.headers.get("authorization");
  if (auth) {
    const m = /^Bearer\s+(.+)$/i.exec(auth.trim());
    if (m) return m[1].trim() || null;
  }
  const x = req.headers.get("x-api-key")?.trim();
  return x || null;
}

// 長さが違っても比較時間が変わらないよう、ハッシュ同士を定数時間で比較する
function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

export type ResolveResult =
  | { ok: true; userId: string }
  | { ok: false; reason: "unauthorized" | "misconfigured" };

/** APIキーから user_id を解決する（将来はここをDB検索に差し替える。async のままにしてある） */
export async function resolveUserId(apiKey: string | null): Promise<ResolveResult> {
  const expected = process.env.MUSE_MCP_API_KEY;
  const owner = process.env.OWNER_USER_ID;
  if (!expected || expected.length < 16 || !owner || !UUID_RE.test(owner)) {
    return { ok: false, reason: "misconfigured" };
  }
  if (!apiKey || !safeEqual(apiKey, expected)) return { ok: false, reason: "unauthorized" };
  return { ok: true, userId: owner };
}
