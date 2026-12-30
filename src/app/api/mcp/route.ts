// リモートMCPエンドポイント（Streamable HTTP・ステートレス）。
// Muse のカスタムコネクタから Authorization: Bearer <KEY> または x-api-key で接続する。
// セッションを持たない（sessionIdGenerator: undefined）ので、Vercel のサーバーレスでそのまま動く。

import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { extractApiKey, resolveUserId } from "@/lib/mcp/auth";
import { createMcpServer } from "@/lib/mcp/server";
import { getSupabaseAdmin } from "@/lib/mcp/supabase-admin";

export const runtime = "nodejs"; // node:crypto を使うため Edge ではなく Node
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

const rpcError = (status: number, code: number, message: string, headers?: Record<string, string>) =>
  json(status, { jsonrpc: "2.0", error: { code, message }, id: null }, headers);

export async function POST(req: Request): Promise<Response> {
  const auth = await resolveUserId(extractApiKey(req));
  if (!auth.ok) {
    if (auth.reason === "misconfigured") {
      console.error("[mcp] 環境変数が未設定です（MUSE_MCP_API_KEY は16文字以上 / OWNER_USER_ID はUUID）");
      return rpcError(500, -32603, "Server is not configured");
    }
    return rpcError(401, -32001, "Unauthorized", { "www-authenticate": 'Bearer realm="mcp"' });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    console.error("[mcp] NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY が未設定です");
    return rpcError(500, -32603, "Server is not configured");
  }

  const server = createMcpServer(auth.userId, supabase);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // ステートレス
    enableJsonResponse: true // SSEで接続を保持せず、JSONで1回返す
  });
  await server.connect(transport);
  try {
    return await transport.handleRequest(req);
  } catch (e) {
    console.error("[mcp] handleRequest error", e);
    return rpcError(500, -32603, "Internal server error");
  }
}

// ステートレス運用なので、サーバー発のSSEストリーム(GET)とセッション終了(DELETE)は提供しない
const notAllowed = () => rpcError(405, -32000, "Method not allowed", { allow: "POST" });
export const GET = notAllowed;
export const DELETE = notAllowed;
