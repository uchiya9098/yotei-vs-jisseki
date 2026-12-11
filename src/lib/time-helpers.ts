// 時間入力の省力化のための純関数

export const DURATION_PRESETS: { label: string; minutes: number }[] = [
  { label: "15分", minutes: 15 },
  { label: "30分", minutes: 30 },
  { label: "45分", minutes: 45 },
  { label: "1時間", minutes: 60 },
  { label: "1時間30分", minutes: 90 },
  { label: "2時間", minutes: 120 }
];

export function toMinutesOfDay(t: string): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(t);
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h > 23 || mi > 59) return null;
  return h * 60 + mi;
}

export function minutesToHHmm(total: number): string {
  const t = ((total % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}

/** HH:mm に分を足す（24時を超えたら翌日の時刻に回り込む） */
export function addMinutesToTime(t: string, minutes: number): string | null {
  const m = toMinutesOfDay(t);
  return m === null ? null : minutesToHHmm(m + minutes);
}

export function nowHHmm(d: Date = new Date()): string {
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export type TimeFields = { start_time: string | null; end_time: string | null };
export type DurationResult =
  | { kind: "range"; start_time: string; end_time: string }
  | { kind: "duration"; minutes: number };

/**
 * 時間ボタン（15分など）を押したときの反映先を決める。
 * 開始あり → 終了 = 開始 + 分 ／ 終了だけ → 開始 = 終了 - 分 ／ どちらも無い → 時間（分）だけを記録
 */
export function applyDuration(fields: TimeFields, minutes: number): DurationResult {
  if (fields.start_time) {
    const end = addMinutesToTime(fields.start_time, minutes);
    if (end) return { kind: "range", start_time: fields.start_time.slice(0, 5), end_time: end };
  }
  if (fields.end_time) {
    const start = addMinutesToTime(fields.end_time, -minutes);
    if (start) return { kind: "range", start_time: start, end_time: fields.end_time.slice(0, 5) };
  }
  return { kind: "duration", minutes };
}
