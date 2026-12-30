// 予定 vs 実績アプリの MCP サーバー（ツール定義）。
// - 呼び出しごとに createMcpServer(userId, supabase) で作る（Vercel のステートレス運用）。
// - supabase は service_role クライアント（RLSを通らない）なので、すべてのクエリで user_id を必ず絞り込む。
// - テーブル/カラムは supabase/schema.sql と src/types/database.ts のとおり
//   （tasks / actual_logs / user_settings）。

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { ActualLog, Task } from "@/types/database";
import { normalizeActual, normalizeTask } from "@/lib/actual-normalize";
import {
  DEFAULT_SETTINGS, OTHER_CATEGORY_ID, newCategoryId, newPresetId, sanitizeSettings,
  getCategoryName, resolveCategoryId, type CategoryDef, type PresetDef, type UserSettings
} from "@/lib/categories";
import { buildAiExportMarkdown } from "@/lib/ai-export";
import { computeMinutesFromRange, formatMinutes } from "@/lib/utils";

// ---------------- 入力の厳密なスキーマ ----------------
const dateStr = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD 形式で指定してください")
  .refine((s) => {
    const [y, m, d] = s.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }, "存在しない日付です");
const timeStr = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "HH:MM（24時間）形式で指定してください");
const uuid = z.string().uuid("UUID 形式の id を指定してください");
const title = z.string().trim().min(1).max(200);
const minutesInt = z.number().int().min(1).max(1440);

const MAX_RANGE_DAYS = 93;
const PAGE = 1000;

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };
const ok = (text: string): ToolResult => ({ content: [{ type: "text", text }] });
const fail = (text: string): ToolResult => ({ content: [{ type: "text", text }], isError: true });

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}
/** アプリの利用者は日本時間。サーバー(UTC)の「今日」ではなく JST の今日を使う */
function todayJst(): string {
  return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}
const hhmm = (t: string | null) => (t ? t.slice(0, 5) : null);

// 返すのは user_id などの内部項目を除いた形
function publicTask(t: Task) {
  return {
    id: t.id, date: t.date, title: t.title, start_time: hhmm(t.start_time), end_time: hhmm(t.end_time),
    estimated_minutes: t.estimated_minutes, is_completed: t.is_completed, category: t.category, sort_order: t.sort_order
  };
}
function publicActual(a: ActualLog) {
  return {
    id: a.id, task_id: a.task_id, date: a.date, title: a.title, start_time: hhmm(a.start_time), end_time: hhmm(a.end_time),
    actual_minutes: a.actual_minutes, time_confirmed: a.time_confirmed, memo: a.memo, category: a.category, sort_order: a.sort_order
  };
}

export function createMcpServer(userId: string, supabase: SupabaseClient): McpServer {
  const server = new McpServer({ name: "yotei-vs-jisseki", version: "1.0.0" });

  // ---------------- 共通ヘルパー（すべて userId で絞り込む） ----------------
  async function loadSettings(): Promise<UserSettings> {
    const { data } = await supabase.from("user_settings").select("categories, presets").eq("user_id", userId).maybeSingle();
    return data ? sanitizeSettings(data) : DEFAULT_SETTINGS;
  }
  async function loadCategories(): Promise<CategoryDef[]> {
    return (await loadSettings()).categories;
  }
  /** list_categories / update_categories 共通の返却形（そのまま update に渡し戻せる） */
  function publicCategories(settings: UserSettings) {
    return settings.categories.map((c) => ({
      id: c.id,
      name: c.name,
      keywords: c.keywords,
      presets: settings.presets.filter((p) => p.categoryId === c.id).map((p) => p.title)
    }));
  }

  /** カテゴリの id または名前から id を返す。見つからなければ null */
  function matchCategory(input: string, cats: CategoryDef[]): string | null {
    const v = input.trim();
    return cats.find((c) => c.id === v)?.id ?? cats.find((c) => c.name === v)?.id ?? null;
  }

  async function fetchAll<T>(table: "tasks" | "actual_logs", from: string, to: string): Promise<T[]> {
    const rows: T[] = [];
    for (let offset = 0; ; offset += PAGE) {
      const { data, error } = await supabase
        .from(table)
        .select("*")
        .eq("user_id", userId)
        .gte("date", from)
        .lte("date", to)
        .order("date", { ascending: true })
        .order("sort_order", { ascending: true })
        .order("id", { ascending: true })
        .range(offset, offset + PAGE - 1);
      if (error) throw new Error(`${table} の取得に失敗しました: ${error.message}`);
      rows.push(...((data ?? []) as T[]));
      if (!data || data.length < PAGE) break;
    }
    return rows;
  }

  async function countOn(table: "tasks" | "actual_logs", date: string): Promise<number> {
    const { count } = await supabase.from(table).select("id", { count: "exact", head: true }).eq("user_id", userId).eq("date", date);
    return count ?? 0;
  }

  async function getTask(id: string): Promise<Task | null> {
    const { data } = await supabase.from("tasks").select("*").eq("id", id).eq("user_id", userId).maybeSingle();
    return data ? normalizeTask(data as Task) : null;
  }
  async function getActual(id: string): Promise<ActualLog | null> {
    const { data } = await supabase.from("actual_logs").select("*").eq("id", id).eq("user_id", userId).maybeSingle();
    return data ? normalizeActual(data as ActualLog) : null;
  }

  /** category 入力を検証して保存用の id にする。undefined = 指定なし, null = 解除 */
  async function resolveCategoryInput(input: string | null | undefined): Promise<{ value: string | null | undefined } | { error: string }> {
    if (input === undefined || input === null) return { value: input };
    const cats = await loadCategories();
    const id = matchCategory(input, cats);
    if (!id) return { error: `カテゴリ「${input}」はありません。list_categories で確認してください。` };
    return { value: id };
  }

  const wrap = (fn: () => Promise<ToolResult>) => async (): Promise<ToolResult> => {
    try {
      return await fn();
    } catch (e) {
      console.error("[mcp] tool error", e);
      return fail(e instanceof Error ? e.message : "不明なエラーが発生しました");
    }
  };

  // ======================================================================
  // 読み取り: get_weekly_log
  // ======================================================================
  server.registerTool(
    "get_weekly_log",
    {
      title: "行動ログの取得",
      description:
        "指定期間（最大93日）の予定と実績を取得します。format=markdown は、カテゴリ別・タスク別の集計と日別ログ（id付き）を返します。" +
        "format=json は予定と実績の生データを返します。集計は「時間を本人が確認した実績」だけを対象にしています。",
      inputSchema: {
        from: dateStr.describe("開始日 YYYY-MM-DD"),
        to: dateStr.describe("終了日 YYYY-MM-DD（含む）"),
        format: z.enum(["markdown", "json"]).default("markdown").describe("出力形式")
      },
      annotations: { readOnlyHint: true, openWorldHint: false }
    },
    async (args) =>
      wrap(async () => {
        const { from, to, format } = args;
        if (from > to) return fail("from は to 以前の日付にしてください。");
        if (daysBetween(from, to) + 1 > MAX_RANGE_DAYS) return fail(`期間は最大${MAX_RANGE_DAYS}日までです。`);

        const [tasksRaw, actualsRaw, categories] = await Promise.all([
          fetchAll<Task>("tasks", from, to),
          fetchAll<ActualLog>("actual_logs", from, to),
          loadCategories()
        ]);
        const tasks = tasksRaw.map(normalizeTask);
        const actuals = actualsRaw.map(normalizeActual);

        if (format === "json") {
          return ok(JSON.stringify({ range: { from, to }, tasks: tasks.map(publicTask), actuals: actuals.map(publicActual) }, null, 2));
        }

        const summary = buildAiExportMarkdown({ tasks, actuals, categories, fromDate: from, toDate: to, todayKey: todayJst() });
        const L: string[] = [summary, "", "## 日別ログ（id付き。修正には update_actual / upsert_task にこの id を使う）"];
        const dates = [...new Set([...tasks.map((t) => t.date), ...actuals.map((a) => a.date)])].sort();
        if (dates.length === 0) L.push("- （この期間の記録はありません）");
        for (const d of dates) {
          L.push("", `### ${d}`);
          for (const t of tasks.filter((x) => x.date === d)) {
            const time = t.start_time || t.end_time ? `${hhmm(t.start_time) ?? "--:--"}~${hhmm(t.end_time) ?? "--:--"}` : "時刻なし";
            const est = t.estimated_minutes != null ? ` 予定${formatMinutes(t.estimated_minutes)}` : "";
            L.push(`- 予定 ${time} ${t.title}${est}${t.is_completed ? " ✔完了" : ""} [${getCategoryName(resolveCategoryId(t.category, t.title, categories), categories)}] id=${t.id}`);
          }
          for (const a of actuals.filter((x) => x.date === d)) {
            const time = a.start_time || a.end_time ? `${hhmm(a.start_time) ?? "--:--"}~${hhmm(a.end_time) ?? "--:--"}` : "時刻なし";
            const min = a.actual_minutes != null ? ` ${formatMinutes(a.actual_minutes)}` : " 時間未入力";
            const link = a.task_id ? ` task_id=${a.task_id}` : "";
            L.push(`- 実績 ${time} ${a.title}${min}${a.time_confirmed ? "" : "（時間未確認）"} [${getCategoryName(resolveCategoryId(a.category, a.title, categories), categories)}]${a.memo ? ` メモ: ${a.memo}` : ""} id=${a.id}${link}`);
          }
        }
        return ok(L.join("\n"));
      })()
  );

  // ======================================================================
  // 読み取り: list_categories
  // ======================================================================
  server.registerTool(
    "list_categories",
    {
      title: "カテゴリ一覧",
      description:
        "カテゴリの id・名前・自動判定キーワード・プリセット（よくやる行動）を返します。" +
        "予定・実績の category には id か名前を指定できます。返却値はそのまま update_categories に渡し戻せます。",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false }
    },
    async () => wrap(async () => ok(JSON.stringify(publicCategories(await loadSettings()), null, 2)))()
  );

  // ======================================================================
  // 書き込み: update_categories
  // ======================================================================
  const categoryInput = z.strictObject({
    id: z.string().trim().regex(/^[A-Za-z0-9_-]+$/, "id の形式が不正です").max(50).optional()
      .describe("既存カテゴリの id（list_categories 参照）。新規カテゴリでは省略"),
    name: z.string().trim().min(1).max(20).describe("カテゴリ名（必須・重複禁止）"),
    keywords: z.array(z.string().trim().min(1).max(30)).max(50).optional()
      .describe("自動判定キーワード。省略時は既存カテゴリのものを保持（新規は空）"),
    presets: z.array(z.string().trim().min(1).max(50)).max(100).optional()
      .describe("プリセット（よくやる行動）の名前一覧。省略時は既存カテゴリのものを保持（新規は空）")
  });
  const categoriesInput = z.array(categoryInput).min(1).max(50).superRefine((cats, ctx) => {
    const names = new Set<string>();
    const ids = new Set<string>();
    cats.forEach((c, i) => {
      if (names.has(c.name)) ctx.addIssue({ code: "custom", path: [i, "name"], message: `カテゴリ名「${c.name}」が重複しています` });
      names.add(c.name);
      if (c.id) {
        if (ids.has(c.id)) ctx.addIssue({ code: "custom", path: [i, "id"], message: `カテゴリ id「${c.id}」が重複しています` });
        ids.add(c.id);
      }
      const presetTitles = new Set<string>();
      (c.presets ?? []).forEach((p, j) => {
        if (presetTitles.has(p)) ctx.addIssue({ code: "custom", path: [i, "presets", j], message: `プリセット「${p}」が重複しています` });
        presetTitles.add(p);
      });
    });
    if (!ids.has(OTHER_CATEGORY_ID)) {
      ctx.addIssue({ code: "custom", message: `「その他」（id=${OTHER_CATEGORY_ID}）は削除できません。配列に含めてください` });
    }
  });

  server.registerTool(
    "update_categories",
    {
      title: "カテゴリ設定を更新",
      description:
        "カテゴリ設定全体を、渡された配列で置き換えます（追加・名前変更・削除・並び替え）。" +
        "既存カテゴリは id を付け、新規は id を省略してください。「その他」（id=other）は削除できません。" +
        "keywords / presets を省略した既存カテゴリは現在の値を保持します。削除したカテゴリのプリセットは「その他」へ移ります。" +
        "まず list_categories で現在値を取得し、それを編集して渡してください。",
      inputSchema: { categories: categoriesInput },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false }
    },
    async (a) =>
      wrap(async () => {
        const current = await loadSettings();
        const currentById = new Map(current.categories.map((c) => [c.id, c]));
        for (const c of a.categories) {
          if (c.id && !currentById.has(c.id)) {
            return fail(`カテゴリ id「${c.id}」は存在しません。新規カテゴリは id を省略してください。`);
          }
        }

        const usedIds = new Set(a.categories.flatMap((c) => (c.id ? [c.id] : [])));
        const categories: CategoryDef[] = a.categories.map((c) => {
          let id = c.id;
          if (!id) {
            do { id = newCategoryId(); } while (usedIds.has(id));
            usedIds.add(id);
          }
          const prev = c.id ? currentById.get(c.id) : undefined;
          return { id, name: c.name, keywords: c.keywords ?? prev?.keywords ?? [] };
        });

        // プリセット: 明示指定があればその一覧で置き換え、省略時は既存を保持。
        // 同名・同カテゴリの既存プリセットは id を引き継ぐ。
        const presets: PresetDef[] = [];
        const pushPreset = (titleText: string, categoryId: string) => {
          if (presets.some((p) => p.categoryId === categoryId && p.title === titleText)) return;
          const prev = current.presets.find((p) => p.categoryId === categoryId && p.title === titleText);
          presets.push({ id: prev?.id ?? newPresetId(), title: titleText, categoryId });
        };
        a.categories.forEach((c, i) => {
          const categoryId = categories[i].id;
          const titles = c.presets ?? (c.id ? current.presets.filter((p) => p.categoryId === c.id).map((p) => p.title) : []);
          titles.forEach((t) => pushPreset(t, categoryId));
        });
        // 削除されたカテゴリのプリセットは消さず「その他」へ（アプリの設定画面と同じ扱い）。
        // ただし明示指定で他カテゴリへ移した同名プリセットは二重にしない。
        const keptIds = new Set(categories.map((c) => c.id));
        for (const p of current.presets) {
          if (keptIds.has(p.categoryId)) continue;
          if (presets.some((x) => x.title === p.title)) continue;
          pushPreset(p.title, OTHER_CATEGORY_ID);
        }

        const next = sanitizeSettings({ categories, presets });
        const { error } = await supabase
          .from("user_settings")
          .upsert(
            { user_id: userId, categories: next.categories, presets: next.presets, updated_at: new Date().toISOString() },
            { onConflict: "user_id" }
          );
        if (error) return fail(`保存に失敗しました: ${error.message}`);
        return ok(`カテゴリ設定を更新しました。\n${JSON.stringify(publicCategories(next), null, 2)}`);
      })()
  );

  // ======================================================================
  // 書き込み: add_actual
  // ======================================================================
  server.registerTool(
    "add_actual",
    {
      title: "実績を追加",
      description:
        "実績を1件追加します。時間は start_time+end_time か duration_minutes のどちらかで指定（両方あれば開始・終了を優先）。" +
        "time_confirmed は、ユーザーが実際にその時間だったと明言した場合だけ true にしてください（既定 false。未確認の時間は集計・参考時間に使われません）。" +
        "task_id を指定する場合は、同じ日の予定の id のみ。",
      inputSchema: {
        date: dateStr,
        title,
        start_time: timeStr.optional(),
        end_time: timeStr.optional(),
        duration_minutes: minutesInt.optional(),
        task_id: uuid.optional().describe("紐づける予定の id（同じ日の予定のみ）。通常は指定しない"),
        memo: z.string().max(1000).optional(),
        category: z.string().max(50).optional().describe("カテゴリの id または名前（list_categories 参照）。省略時はタイトルから自動判定"),
        time_confirmed: z.boolean().default(false)
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
    },
    async (a) =>
      wrap(async () => {
        if (a.start_time && a.end_time && a.start_time === a.end_time) return fail("開始と終了が同じ時刻です。");
        if (a.task_id) {
          const t = await getTask(a.task_id);
          if (!t) return fail("task_id の予定が見つかりません。");
          if (t.date !== a.date) return fail("task_id の予定は、実績と同じ日のものだけ指定できます。");
        }
        const cat = await resolveCategoryInput(a.category);
        if ("error" in cat) return fail(cat.error);
        const category = cat.value ?? null;

        const minutes = computeMinutesFromRange(a.start_time ?? null, a.end_time ?? null) ?? a.duration_minutes ?? null;
        const row = {
          user_id: userId,
          date: a.date,
          task_id: a.task_id ?? null,
          title: a.title,
          start_time: a.start_time ?? null,
          end_time: a.end_time ?? null,
          actual_minutes: minutes,
          memo: a.memo ?? null,
          time_confirmed: minutes !== null && a.time_confirmed,
          category,
          sort_order: await countOn("actual_logs", a.date)
        };
        const { data, error } = await supabase.from("actual_logs").insert(row).select("*").single();
        if (error) return fail(`保存に失敗しました: ${error.message}`);
        return ok(`実績を追加しました。\n${JSON.stringify(publicActual(normalizeActual(data as ActualLog)), null, 2)}`);
      })()
  );

  // ======================================================================
  // 書き込み: update_actual
  // ======================================================================
  server.registerTool(
    "update_actual",
    {
      title: "実績を修正",
      description:
        "既存の実績を id で指定して修正します（指定した項目だけ変更。null で解除できる項目: start_time, end_time, memo, task_id, category）。" +
        "時刻を変えると所要時間は再計算され、time_confirmed を明示しない限り未確認に戻ります。日付の変更はできません。",
      inputSchema: {
        id: uuid,
        title: title.optional(),
        start_time: timeStr.nullable().optional(),
        end_time: timeStr.nullable().optional(),
        duration_minutes: minutesInt.optional().describe("開始・終了が無い実績の所要時間（分）"),
        memo: z.string().max(1000).nullable().optional(),
        task_id: uuid.nullable().optional(),
        category: z.string().max(50).nullable().optional(),
        time_confirmed: z.boolean().optional()
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    },
    async (a) =>
      wrap(async () => {
        const current = await getActual(a.id);
        if (!current) return fail("指定した id の実績が見つかりません。");

        const patch: Record<string, unknown> = {};
        if (a.title !== undefined) patch.title = a.title;
        if (a.memo !== undefined) patch.memo = a.memo;

        if (a.task_id !== undefined) {
          if (a.task_id !== null) {
            const t = await getTask(a.task_id);
            if (!t) return fail("task_id の予定が見つかりません。");
            if (t.date !== current.date) return fail("この実績と同じ日の予定にだけ紐づけできます。");
          }
          patch.task_id = a.task_id;
        }
        if (a.category !== undefined) {
          const cat = await resolveCategoryInput(a.category);
          if ("error" in cat) return fail(cat.error);
          patch.category = cat.value;
        }

        const timeChanged = a.start_time !== undefined || a.end_time !== undefined;
        const nextStart = a.start_time !== undefined ? a.start_time : hhmm(current.start_time);
        const nextEnd = a.end_time !== undefined ? a.end_time : hhmm(current.end_time);
        if (nextStart && nextEnd && nextStart === nextEnd) return fail("開始と終了が同じ時刻です。");
        const range = computeMinutesFromRange(nextStart, nextEnd);

        if (a.duration_minutes !== undefined && range !== null) {
          return fail("開始・終了が揃っているため、duration_minutes は指定できません（開始・終了から計算されます）。");
        }
        if (timeChanged) {
          patch.start_time = nextStart;
          patch.end_time = nextEnd;
          patch.actual_minutes = range ?? a.duration_minutes ?? null;
        } else if (a.duration_minutes !== undefined) {
          patch.actual_minutes = a.duration_minutes;
        }
        const minutesChanged = "actual_minutes" in patch && patch.actual_minutes !== current.actual_minutes;
        if (a.time_confirmed !== undefined) {
          patch.time_confirmed = a.time_confirmed && ((patch.actual_minutes as number | null | undefined) ?? current.actual_minutes) !== null;
        } else if (timeChanged || minutesChanged) {
          patch.time_confirmed = false; // 時間が変わったのに本人確認の指示が無ければ、確認済みにしない
        }

        if (Object.keys(patch).length === 0) return fail("変更する項目がありません。");
        const { data, error } = await supabase.from("actual_logs").update(patch).eq("id", a.id).eq("user_id", userId).select("*").single();
        if (error) return fail(`保存に失敗しました: ${error.message}`);
        return ok(`実績を更新しました。\n${JSON.stringify(publicActual(normalizeActual(data as ActualLog)), null, 2)}`);
      })()
  );

  // ======================================================================
  // 書き込み: upsert_task
  // ======================================================================
  server.registerTool(
    "upsert_task",
    {
      title: "予定を登録・修正",
      description:
        "予定を登録または修正します。id を指定すると修正（指定した項目だけ変更）、id なしなら新規登録（date と title が必須）。" +
        "estimated_minutes を省略して開始・終了を指定した場合は、時間枠から所要時間を計算します。",
      inputSchema: {
        id: uuid.optional().describe("修正するときだけ指定"),
        date: dateStr.optional().describe("新規登録では必須。修正では変更しない場合は省略"),
        title: title.optional(),
        start_time: timeStr.nullable().optional(),
        end_time: timeStr.nullable().optional(),
        estimated_minutes: minutesInt.nullable().optional(),
        is_completed: z.boolean().optional(),
        category: z.string().max(50).nullable().optional()
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
    },
    async (a) =>
      wrap(async () => {
        const cat = await resolveCategoryInput(a.category);
        if ("error" in cat) return fail(cat.error);

        if (!a.id) {
          if (!a.date || !a.title) return fail("新規登録には date と title が必要です。");
          if (a.start_time && a.end_time && a.start_time === a.end_time) return fail("開始と終了が同じ時刻です。");
          const row = {
            user_id: userId,
            date: a.date,
            title: a.title,
            start_time: a.start_time ?? null,
            end_time: a.end_time ?? null,
            estimated_minutes: a.estimated_minutes ?? computeMinutesFromRange(a.start_time ?? null, a.end_time ?? null),
            is_completed: a.is_completed ?? false,
            category: cat.value ?? null,
            sort_order: await countOn("tasks", a.date)
          };
          const { data, error } = await supabase.from("tasks").insert(row).select("*").single();
          if (error) return fail(`保存に失敗しました: ${error.message}`);
          return ok(`予定を登録しました。\n${JSON.stringify(publicTask(normalizeTask(data as Task)), null, 2)}`);
        }

        const current = await getTask(a.id);
        if (!current) return fail("指定した id の予定が見つかりません。");
        const patch: Record<string, unknown> = {};
        if (a.title !== undefined) patch.title = a.title;
        if (a.date !== undefined && a.date !== current.date) {
          // 実績が紐づいている予定の日付は変えない（紐づけは同じ日のみ許可しているため）
          const { count } = await supabase.from("actual_logs").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("task_id", a.id);
          if ((count ?? 0) > 0) return fail("実績が紐づいている予定の日付は変更できません。");
          patch.date = a.date;
        }
        if (a.is_completed !== undefined) patch.is_completed = a.is_completed;
        if (a.category !== undefined) patch.category = cat.value;

        const timeChanged = a.start_time !== undefined || a.end_time !== undefined;
        const nextStart = a.start_time !== undefined ? a.start_time : hhmm(current.start_time);
        const nextEnd = a.end_time !== undefined ? a.end_time : hhmm(current.end_time);
        if (nextStart && nextEnd && nextStart === nextEnd) return fail("開始と終了が同じ時刻です。");
        if (timeChanged) {
          patch.start_time = nextStart;
          patch.end_time = nextEnd;
        }
        if (a.estimated_minutes !== undefined) {
          patch.estimated_minutes = a.estimated_minutes;
        } else if (timeChanged) {
          // アプリと同じ扱い: 本人が選んだ所要時間（時間枠と異なる値）は上書きしない
          const derivedNow = computeMinutesFromRange(hhmm(current.start_time), hhmm(current.end_time));
          const explicit = current.estimated_minutes != null && current.estimated_minutes !== derivedNow;
          if (!explicit) patch.estimated_minutes = computeMinutesFromRange(nextStart, nextEnd);
        }

        if (Object.keys(patch).length === 0) return fail("変更する項目がありません。");
        const { data, error } = await supabase.from("tasks").update(patch).eq("id", a.id).eq("user_id", userId).select("*").single();
        if (error) return fail(`保存に失敗しました: ${error.message}`);
        return ok(`予定を更新しました。\n${JSON.stringify(publicTask(normalizeTask(data as Task)), null, 2)}`);
      })()
  );

  return server;
}
