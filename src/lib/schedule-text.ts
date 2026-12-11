// 複数行テキストから予定／実績の行を取り出すパーサ（AIは使わない・純関数）
//
// 対応する書き方の例:
//   16:00~17:30 勉強 / 16:00〜17:30勉強 / 16:00-17:30 勉強 / 16時〜17時半 イラスト制作
//   12/11（日付だけの行）→ 以降の行の日付が切り替わる
//   30分 散歩 / 1時間30分 読書（時刻の範囲が無いときは所要時間として扱う）
//   「- 」「・」「1. 」などの行頭記号と、**太字**・# 見出しは取り除く
// 日付をまたぐ行（23:00~01:00）は翌日の終了として扱い、警告を付ける。

import { computeMinutesFromRange, toDateKey } from "@/lib/utils";

export type ParsedLine = {
  lineNo: number; // 1始まり
  raw: string;
  date: string; // YYYY-MM-DD
  title: string;
  start_time: string | null; // HH:mm
  end_time: string | null;
  minutes: number | null; // 範囲があれば算出、無ければ所要時間の指定値
  crossesMidnight: boolean;
  warnings: string[];
  error: string | null;
};

const SEP = "(?:~|〜|～|-|–|—|―|ー|−|から)";
// 時刻トークン: 午前/午後 + (H:MM | H時M分 | H時半 | H時)。「時間」は除外
const TIME = "(?:午前|午後)?\\s*(?:\\d{1,2}:\\d{2}|\\d{1,2}時(?!間)(?:半|\\d{1,2}分?)?)";
const RANGE_RE = new RegExp(`(${TIME})\\s*${SEP}\\s*(${TIME})`);
const SINGLE_RE = new RegExp(`(${TIME})`);
const DURATION_RE = /(?:(\d+(?:\.\d+)?)\s*時間\s*(半|(\d{1,2})\s*分)?|(\d{1,3})\s*分)/;

function pad(n: number) {
  return String(n).padStart(2, "0");
}

/** 時刻トークン → HH:mm（不正なら null） */
export function parseTimeToken(token: string): string | null {
  let t = token.trim();
  let ampm: "am" | "pm" | null = null;
  if (t.startsWith("午前")) { ampm = "am"; t = t.slice(2).trim(); }
  else if (t.startsWith("午後")) { ampm = "pm"; t = t.slice(2).trim(); }
  let h: number, m: number;
  let r = /^(\d{1,2}):(\d{2})$/.exec(t);
  if (r) { h = Number(r[1]); m = Number(r[2]); }
  else if ((r = /^(\d{1,2})時半$/.exec(t))) { h = Number(r[1]); m = 30; }
  else if ((r = /^(\d{1,2})時(?:(\d{1,2})分?)?$/.exec(t))) { h = Number(r[1]); m = r[2] ? Number(r[2]) : 0; }
  else return null;
  if (ampm === "pm" && h < 12) h += 12;
  if (ampm === "am" && h === 12) h = 0;
  if (h > 23 || m > 59) return null;
  return `${pad(h)}:${pad(m)}`;
}

function parseDuration(s: string): number | null {
  const m = DURATION_RE.exec(s);
  if (!m) return null;
  if (m[4]) return Number(m[4]);
  const hours = Number(m[1]);
  let min = Math.round(hours * 60);
  if (m[2] === "半") min += 30;
  else if (m[3]) min += Number(m[3]);
  return min;
}

/** 日付だけの行なら YYYY-MM-DD を返す。year は省略時の年。 */
function parseDateLine(line: string, year: number): string | null {
  const s = line.replace(/[（(][^）)]*[）)]/g, "").replace(/[:：]$/, "").trim();
  let m = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/.exec(s);
  let y = year, mo: number, d: number;
  if (m) { y = Number(m[1]); mo = Number(m[2]); d = Number(m[3]); }
  else if ((m = /^(\d{1,2})[/月.](\d{1,2})日?$/.exec(s))) { mo = Number(m[1]); d = Number(m[2]); }
  else return null;
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return toDateKey(dt);
}

function cleanTitle(s: string): string {
  return s
    .replace(/[*_`#]/g, "")
    .replace(/^[\s\-–—:：、,・|｜>]+|[\s\-–—:：、,・|｜]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseScheduleText(text: string, defaultDate: string): ParsedLine[] {
  const year = Number(defaultDate.slice(0, 4));
  let date = defaultDate;
  const out: ParsedLine[] = [];
  const lines = text.normalize("NFKC").split(/\r?\n/);

  lines.forEach((rawLine, i) => {
    let line = rawLine
      .replace(/^\s*(?:[-*+・●○■□▶▷>]|\d+[.)．])\s+/, "")
      .replace(/^\s*#+\s*/, "")
      .replace(/\*\*/g, "")
      .trim();
    if (!line) return;

    const asDate = parseDateLine(line, year);
    if (asDate) { date = asDate; return; }

    const base: ParsedLine = {
      lineNo: i + 1, raw: rawLine, date, title: "", start_time: null, end_time: null,
      minutes: null, crossesMidnight: false, warnings: [], error: null
    };

    const range = RANGE_RE.exec(line);
    if (range) {
      const s = parseTimeToken(range[1]);
      const e = parseTimeToken(range[2]);
      base.title = cleanTitle(line.replace(range[0], " "));
      if (!s || !e) { base.error = "時刻を読み取れません"; out.push(base); return; }
      if (s === e) { base.error = "開始と終了が同じ時刻です"; out.push(base); return; }
      base.start_time = s;
      base.end_time = e;
      base.minutes = computeMinutesFromRange(s, e);
      if (e < s) {
        base.crossesMidnight = true;
        base.warnings.push("日付をまたぎます（終了は翌日として計算）");
      }
    } else {
      const dur = parseDuration(line);
      if (dur !== null) {
        base.minutes = dur;
        base.title = cleanTitle(line.replace(DURATION_RE, " "));
        if (dur <= 0 || dur > 24 * 60) { base.error = "所要時間が不正です"; out.push(base); return; }
      } else {
        const single = SINGLE_RE.exec(line);
        if (single) {
          const s = parseTimeToken(single[1]);
          base.title = cleanTitle(line.replace(single[0], " "));
          if (!s) { base.error = "時刻を読み取れません"; out.push(base); return; }
          base.start_time = s;
          base.warnings.push("開始時刻のみ（終了・時間は未入力）");
        } else {
          base.title = cleanTitle(line);
          base.warnings.push("時間の指定がありません");
        }
      }
    }
    if (!base.title) base.error = "タイトルがありません";
    out.push(base);
  });
  return out;
}
