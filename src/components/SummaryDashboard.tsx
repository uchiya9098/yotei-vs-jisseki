"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CalendarDays, ChevronLeft, ChevronRight, Loader2, Search, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { ActualLog, PeriodMode, Task } from "@/types/database";
import {
  addDays,
  addMonths,
  buildTaskDiffs,
  cn,
  formatDateRangeLabel,
  formatDayLabel,
  formatMinutes,
  getActualMinutes,
  getRangeForMode,
  rangeIncludesToday,
  toDateKey
} from "@/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import MarkdownExportDialog from "@/components/MarkdownExportDialog";
import WeeklyInsights from "@/components/WeeklyInsights";
import CategoryBreakdown from "@/components/CategoryBreakdown";
import IllustrationStatsSection from "@/components/IllustrationStatsSection";
import { computeWeeklyInsights } from "@/lib/weekly-insights";
import {
  DEFAULT_CATEGORIES,
  getCategoryName,
  resolveCategoryId,
  sanitizeSettings,
  type CategoryDef
} from "@/lib/categories";

export default function SummaryDashboard({ userId }: { userId: string }) {
  const supabase = useMemo(() => createClient(), []);

  const [mode, setMode] = useState<PeriodMode>("week");
  const [anchorDate, setAnchorDate] = useState(() => new Date());
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [categories, setCategories] = useState<CategoryDef[]>(DEFAULT_CATEGORIES);

  const range = useMemo(() => getRangeForMode(mode, anchorDate), [mode, anchorDate]);
  const rangeStartKey = toDateKey(range.start);
  const rangeEndKey = toDateKey(range.end);
  const isCurrentPeriod = useMemo(() => rangeIncludesToday(range.start, range.end), [range]);

  const [tasks, setTasks] = useState<Task[]>([]);
  const [actuals, setActuals] = useState<ActualLog[]>([]);
  const [loading, setLoading] = useState(true);
  const loadIdRef = useRef(0);

  // 過去記録の検索（全期間）＋カテゴリ絞り込み
  const [query, setQuery] = useState("");
  const [searchCategory, setSearchCategory] = useState<string>("all");
  const [searchResults, setSearchResults] = useState<ActualLog[] | null>(null);
  const [searching, setSearching] = useState(false);
  const searchIdRef = useRef(0);

  useEffect(() => {
    (async () => {
      const { data } = await supabase
        .from("user_settings")
        .select("categories, presets")
        .eq("user_id", userId)
        .maybeSingle();
      if (data) setCategories(sanitizeSettings(data).categories);
    })();
  }, [supabase, userId]);

  const loadData = useCallback(async () => {
    const loadId = ++loadIdRef.current;
    setLoading(true);
    const [{ data: taskData }, { data: actualData }] = await Promise.all([
      supabase.from("tasks").select("*").eq("user_id", userId).gte("date", rangeStartKey).lte("date", rangeEndKey),
      supabase.from("actual_logs").select("*").eq("user_id", userId).gte("date", rangeStartKey).lte("date", rangeEndKey)
    ]);
    if (loadId !== loadIdRef.current) return;
    setTasks(taskData ?? []);
    setActuals(actualData ?? []);
    setLoading(false);
  }, [supabase, userId, rangeStartKey, rangeEndKey]);

  useEffect(() => { loadData(); }, [loadData]);

  // イラスト集計の累計・直近8週・前期間比較用に、全期間の実績を一度だけ読む
  const [historyActuals, setHistoryActuals] = useState<ActualLog[] | null>(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      const { data } = await supabase
        .from("actual_logs")
        .select("*")
        .eq("user_id", userId)
        .order("date", { ascending: true });
      if (alive) setHistoryActuals(data ?? []);
    })();
    return () => { alive = false; };
  }, [supabase, userId]);

  // 検索：タイトル部分一致（全期間、新しい順、最大200件）。カテゴリ絞り込みは表示時に行う。
  const runSearch = useCallback(async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) { setSearchResults(null); return; }
    const id = ++searchIdRef.current;
    setSearching(true);
    const escaped = trimmed.replace(/[%_\\]/g, "\\$&");
    const { data } = await supabase
      .from("actual_logs")
      .select("*")
      .eq("user_id", userId)
      .ilike("title", `%${escaped}%`)
      .order("date", { ascending: false })
      .limit(200);
    if (id !== searchIdRef.current) return;
    setSearchResults(data ?? []);
    setSearching(false);
  }, [supabase, userId]);

  useEffect(() => {
    const t = setTimeout(() => runSearch(query), 350);
    return () => clearTimeout(t);
  }, [query, runSearch]);

  const filteredSearch = useMemo(() => {
    if (!searchResults) return null;
    if (searchCategory === "all") return searchResults;
    return searchResults.filter((a) => resolveCategoryId(a.category, a.title, categories) === searchCategory);
  }, [searchResults, searchCategory, categories]);

  const diffs = useMemo(() => buildTaskDiffs(tasks, actuals), [tasks, actuals]);
  const weeklyInsights = useMemo(() => computeWeeklyInsights(tasks, actuals, diffs), [tasks, actuals, diffs]);

  const stats = useMemo(() => {
    const totalActualMinutes = actuals.reduce((sum, a) => sum + (getActualMinutes(a) ?? 0), 0);
    const recordDays = new Set(actuals.map((a) => a.date)).size;
    const completed = tasks.filter((t) => t.is_completed).length;
    const achievementRate = tasks.length > 0 ? Math.round((completed / tasks.length) * 100) : 0;
    const withDiff = diffs.filter((d) => d.diffMinutes !== null);
    const totalOver = withDiff.reduce((sum, d) => sum + Math.max(0, d.diffMinutes ?? 0), 0);
    const totalUnder = withDiff.reduce((sum, d) => sum + Math.min(0, d.diffMinutes ?? 0), 0);
    return { totalActualMinutes, recordDays, achievementRate, totalOver, totalUnder };
  }, [tasks, actuals, diffs]);

  const dailyBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of actuals) map.set(a.date, (map.get(a.date) ?? 0) + (getActualMinutes(a) ?? 0));
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [actuals]);
  const maxDaily = Math.max(1, ...dailyBreakdown.map(([, m]) => m));

  const groupedActuals = useMemo(() => {
    const map = new Map<string, ActualLog[]>();
    for (const a of actuals) {
      const list = map.get(a.date) ?? [];
      list.push(a);
      map.set(a.date, list);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, logs]) => ({
        date,
        logs: [...logs].sort((x, y) => (x.start_time ?? "").localeCompare(y.start_time ?? ""))
      }));
  }, [actuals]);

  const goPrev = () => setAnchorDate((d) => (mode === "week" ? addDays(d, -7) : addMonths(d, -1)));
  const goNext = () => setAnchorDate((d) => (mode === "week" ? addDays(d, 7) : addMonths(d, 1)));
  const goToday = () => setAnchorDate(new Date());
  const selectMode = (nextMode: PeriodMode) => { setMode(nextMode); setAnchorDate(new Date()); };

  const renderLog = (log: ActualLog, showDate = false) => (
    <li key={log.id} className="rounded-lg border border-line bg-paper px-3 py-2">
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 flex-1 truncate text-sm text-ink">{log.title}</span>
        <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-ink/50">
          {getCategoryName(resolveCategoryId(log.category, log.title, categories), categories)}
        </span>
        <span className="shrink-0 text-xs font-semibold text-actual">
          {getActualMinutes(log) !== null ? formatMinutes(getActualMinutes(log)) : "―"}
        </span>
      </div>
      <p className="mt-0.5 text-[11px] text-ink/40">
        {showDate && `${formatDayLabel(log.date)} `}
        {(log.start_time || log.end_time) && `${log.start_time?.slice(0, 5) ?? "―"} 〜 ${log.end_time?.slice(0, 5) ?? "―"}`}
      </p>
      {log.memo && <p className="mt-1 text-[11px] text-ink/50">{log.memo}</p>}
    </li>
  );

  return (
    <div className="min-h-screen bg-paper pb-10">
      <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-line bg-paper/90 px-4 py-3 backdrop-blur">
        <Link href="/" className="flex items-center gap-1 rounded-full p-2 text-ink/60 transition hover:bg-white">
          <ArrowLeft size={18} />
        </Link>
        <h1 className="font-display text-sm font-bold text-ink">振り返り</h1>
        <div className="ml-auto">
          <MarkdownExportDialog userId={userId} />
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-4 p-4">
        {/* 過去記録の検索・絞り込み */}
        <section className="rounded-card border border-line bg-white p-4">
          <h2 className="mb-2 font-display text-sm font-bold text-ink/70">過去の記録を探す</h2>
          <div className="flex flex-wrap gap-2">
            <label className="relative min-w-0 flex-1">
              <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink/30" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="タイトルで検索（全期間）"
                className="w-full rounded-lg border border-line bg-paper py-2 pl-8 pr-8 text-sm outline-none focus:border-plan"
              />
              {query && (
                <button type="button" onClick={() => setQuery("")} aria-label="検索を消す" className="absolute right-2 top-1/2 -translate-y-1/2 text-ink/30 hover:text-ink/60">
                  <X size={14} />
                </button>
              )}
            </label>
            <select
              value={searchCategory}
              onChange={(e) => setSearchCategory(e.target.value)}
              aria-label="カテゴリで絞り込み"
              className="rounded-lg border border-line bg-paper px-2 py-2 text-sm text-ink/70 outline-none"
            >
              <option value="all">全カテゴリ</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          {filteredSearch !== null && (
            <div className="mt-3">
              {searching ? (
                <p className="flex items-center gap-2 text-xs text-ink/40"><Loader2 className="animate-spin" size={14} /> 検索中…</p>
              ) : filteredSearch.length === 0 ? (
                <p className="rounded-lg bg-paper px-3 py-4 text-center text-xs text-ink/40">見つかりませんでした</p>
              ) : (
                <>
                  <p className="mb-2 text-[11px] text-ink/40">
                    {filteredSearch.length}件（合計 {formatMinutes(filteredSearch.reduce((s, a) => s + (getActualMinutes(a) ?? 0), 0))}）
                    {searchResults && searchResults.length >= 200 && "／新しい200件まで表示"}
                  </p>
                  <ul className="scrollbar-thin max-h-96 space-y-1.5 overflow-y-auto pr-0.5">
                    {filteredSearch.map((log) => renderLog(log, true))}
                  </ul>
                </>
              )}
            </div>
          )}
        </section>

        {/* 週/月 切り替え */}
        <div className="flex gap-1 rounded-full border border-line bg-white p-1">
          {([{ key: "week", label: "週表示" }, { key: "month", label: "月表示" }] as { key: PeriodMode; label: string }[]).map((tab) => (
            <button
              key={tab.key}
              onClick={() => selectMode(tab.key)}
              className={cn("flex-1 rounded-full px-3 py-1.5 text-sm font-semibold transition", mode === tab.key ? "bg-plan text-white" : "text-ink/50 hover:bg-paper")}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center justify-center gap-1">
          <button onClick={goPrev} aria-label={mode === "week" ? "前週" : "前月"} className="rounded-full p-2 text-ink/50 transition hover:bg-white">
            <ChevronLeft size={18} />
          </button>
          <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
            <PopoverTrigger asChild>
              <button className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold text-ink hover:bg-white">
                {formatDateRangeLabel(range.start, range.end)}
                <CalendarDays size={14} className="text-ink/40" />
              </button>
            </PopoverTrigger>
            <PopoverContent align="center">
              <Calendar
                mode="single"
                selected={anchorDate}
                defaultMonth={anchorDate}
                onSelect={(date) => { if (!date) return; setAnchorDate(date); setCalendarOpen(false); }}
              />
            </PopoverContent>
          </Popover>
          <button onClick={goNext} aria-label={mode === "week" ? "次週" : "次月"} className="rounded-full p-2 text-ink/50 transition hover:bg-white">
            <ChevronRight size={18} />
          </button>
          {!isCurrentPeriod && (
            <button onClick={goToday} className="ml-1 rounded-full px-2.5 py-1 text-xs font-semibold text-plan hover:bg-white">
              {mode === "week" ? "今週に戻る" : "今月に戻る"}
            </button>
          )}
        </div>

        {loading ? (
          <div className="flex justify-center py-10 text-ink/30">
            <Loader2 className="animate-spin" size={20} />
          </div>
        ) : (
          <>
            {/* 主役：カテゴリ別時間配分 */}
            <CategoryBreakdown
              actuals={actuals}
              categories={categories}
              title={mode === "week" ? "今週のカテゴリ別 時間配分" : "今月のカテゴリ別 時間配分"}
            />

            {/* イラスト集計：週20時間目標との差をカテゴリ配分のすぐ下に常時表示 */}
            <IllustrationStatsSection
              actuals={actuals}
              historyActuals={historyActuals}
              categories={categories}
              mode={mode}
              rangeStartKey={rangeStartKey}
              rangeEndKey={rangeEndKey}
              isCurrentPeriod={isCurrentPeriod}
            />

            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-card border border-line bg-white px-2 py-4 text-center">
                <p className="text-xl font-bold text-ink">{formatMinutes(stats.totalActualMinutes)}</p>
                <p className="mt-1 text-[10px] text-ink/50">総実績時間</p>
              </div>
              <div className="rounded-card border border-line bg-white px-2 py-4 text-center">
                <p className="text-xl font-bold text-ink">{stats.recordDays}日</p>
                <p className="mt-1 text-[10px] text-ink/50">記録した日</p>
              </div>
              <div className="rounded-card border border-line bg-white px-2 py-4 text-center">
                <p className="text-xl font-bold text-ink">
                  {stats.recordDays > 0 ? formatMinutes(Math.round(stats.totalActualMinutes / stats.recordDays)) : "―"}
                </p>
                <p className="mt-1 text-[10px] text-ink/50">1日平均</p>
              </div>
            </div>

            {/* 日別ブレークダウン（バー付き） */}
            {dailyBreakdown.length > 0 && (
              <div className="rounded-card border border-line bg-white p-4">
                <h2 className="mb-2 font-display text-sm font-bold text-ink/70">日別の実績時間</h2>
                <ul className="space-y-1.5">
                  {dailyBreakdown.map(([date, minutes]) => (
                    <li key={date} className="flex items-center gap-2 text-sm">
                      <span className="w-24 shrink-0 text-ink/60">{formatDayLabel(date)}</span>
                      <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-paper">
                        <span className="block h-full rounded-full bg-actual/60" style={{ width: `${(minutes / maxDaily) * 100}%` }} />
                      </span>
                      <span className="w-20 shrink-0 text-right font-semibold text-ink">{formatMinutes(minutes)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* 期間内の実績一覧 */}
            <div className="rounded-card border border-line bg-white p-4">
              <h2 className="mb-2 font-display text-sm font-bold text-ink/70">期間内の実績一覧</h2>
              {groupedActuals.length === 0 ? (
                <p className="rounded-lg bg-paper px-3 py-6 text-center text-xs text-ink/40">この期間の実績はまだありません</p>
              ) : (
                <div className="space-y-3">
                  {groupedActuals.map(({ date, logs }) => (
                    <div key={date}>
                      <p className="mb-1.5 text-xs font-semibold text-ink/50">{formatDayLabel(date)}</p>
                      <ul className="space-y-1.5">{logs.map((log) => renderLog(log))}</ul>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* ズレ系は折りたたみに下げる */}
            <details className="rounded-card border border-line bg-white p-4">
              <summary className="cursor-pointer text-sm font-bold text-ink/50">
                予定とのズレ（達成率 {stats.achievementRate}%／超過 +{formatMinutes(stats.totalOver)}／短縮 {formatMinutes(stats.totalUnder)}）
              </summary>
              <div className="mt-3 space-y-4">
                {mode === "week" ? (
                  <WeeklyInsights key={rangeStartKey} insights={weeklyInsights} />
                ) : (
                  <p className="text-xs text-ink/40">ズレの傾向は週表示で見られます。</p>
                )}
              </div>
            </details>
          </>
        )}
      </main>
    </div>
  );
}
