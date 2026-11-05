/**
 * Timezone-aware date helpers (no dependencies; uses Intl).
 *
 * Conventions
 * - A "local date" is a `YYYY-MM-DD` string interpreted in an IANA timezone.
 * - A "local time" is `HH:mm` (24h).
 * - Instants are epoch milliseconds (UTC).
 * - Occurrences keep the timezone they were created in, so changing the profile
 *   timezone later never moves historical commitments to another calendar day.
 */

export type LocalDate = string; // YYYY-MM-DD
export type LocalTime = string; // HH:mm

const dtfCache = new Map<string, Intl.DateTimeFormat>();

function formatter(tz: string): Intl.DateTimeFormat {
  let f = dtfCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    dtfCache.set(tz, f);
  }
  return f;
}

export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function browserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

interface Parts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function zonedParts(ms: number, tz: string): Parts {
  const out: Record<string, number> = {};
  for (const p of formatter(tz).formatToParts(new Date(ms))) {
    if (p.type !== "literal") out[p.type] = Number(p.value);
  }
  return {
    year: out.year,
    month: out.month,
    day: out.day,
    hour: out.hour === 24 ? 0 : out.hour,
    minute: out.minute,
    second: out.second,
  };
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

/** Local calendar date of an instant in the given timezone. */
export function localDateOf(ms: number, tz: string): LocalDate {
  const p = zonedParts(ms, tz);
  return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}`;
}

export function localTimeOf(ms: number, tz: string): LocalTime {
  const p = zonedParts(ms, tz);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

/** Offset (ms) of `tz` from UTC at instant `ms`. */
export function tzOffsetMs(ms: number, tz: string): number {
  const p = zonedParts(ms, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(ms / 1000) * 1000;
}

export function parseDate(d: LocalDate): { y: number; m: number; d: number } {
  const [y, m, day] = d.split("-").map(Number);
  return { y, m, d: day };
}

export function isValidLocalDate(d: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const { y, m, d: day } = parseDate(d);
  const t = new Date(Date.UTC(y, m - 1, day));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === day;
}

export function isValidLocalTime(t: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
}

/**
 * Convert a wall-clock date+time in `tz` to a UTC instant.
 * Handles DST: a non-existent time (spring-forward gap) resolves to the instant
 * just after the gap; an ambiguous time (fall-back overlap) resolves to the first occurrence.
 */
export function zonedToUtc(date: LocalDate, time: LocalTime, tz: string, seconds = 0, ms = 0): number {
  const { y, m, d } = parseDate(date);
  const [hh, mm] = time.split(":").map(Number);
  const wall = Date.UTC(y, m - 1, d, hh, mm, seconds, ms);
  // Try both candidate offsets around the wall time and pick the consistent one.
  const o1 = tzOffsetMs(wall - 24 * 3600_000, tz);
  const o2 = tzOffsetMs(wall + 24 * 3600_000, tz);
  const candidates = Array.from(new Set([o1, o2])).map((o) => wall - o);
  const valid = candidates.filter((c) => tzOffsetMs(c, tz) === wall - c);
  if (valid.length > 0) return Math.min(...valid); // ambiguous -> earliest
  // Gap: shift forward by the size of the gap.
  return wall - Math.min(o1, o2);
}

export function addDays(date: LocalDate, n: number): LocalDate {
  const { y, m, d } = parseDate(date);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${pad(t.getUTCFullYear(), 4)}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

export function addMonthsClamped(date: LocalDate, n: number, anchorDay?: number): LocalDate {
  const { y, m, d } = parseDate(date);
  const day = anchorDay ?? d;
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = total % 12;
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return `${pad(ny, 4)}-${pad(nm + 1)}-${pad(Math.min(day, last))}`;
}

export function diffDays(a: LocalDate, b: LocalDate): number {
  const pa = parseDate(a);
  const pb = parseDate(b);
  return Math.round((Date.UTC(pb.y, pb.m - 1, pb.d) - Date.UTC(pa.y, pa.m - 1, pa.d)) / 86400000);
}

/** 0 = Sunday … 6 = Saturday */
export function weekdayOf(date: LocalDate): number {
  const { y, m, d } = parseDate(date);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function startOfWeek(date: LocalDate, weekStart: 0 | 1 | 6 = 1): LocalDate {
  const wd = weekdayOf(date);
  const delta = (wd - weekStart + 7) % 7;
  return addDays(date, -delta);
}

export function startOfMonth(date: LocalDate): LocalDate {
  return date.slice(0, 8) + "01";
}

export function endOfMonth(date: LocalDate): LocalDate {
  const { y, m } = parseDate(date);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${pad(y, 4)}-${pad(m)}-${pad(last)}`;
}

export function eachDay(from: LocalDate, to: LocalDate): LocalDate[] {
  const out: LocalDate[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export function minutesBetween(start: LocalTime, end: LocalTime): number {
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  return eh * 60 + em - (sh * 60 + sm);
}

export function addMinutesToTime(time: LocalTime, mins: number): LocalTime {
  const [h, m] = time.split(":").map(Number);
  const total = Math.max(0, Math.min(23 * 60 + 59, h * 60 + m + mins));
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

// ---------- Display formatting ----------

export type DateFormatPref = "MDY" | "DMY" | "YMD";
export type TimeFormatPref = "12h" | "24h";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export const monthName = (m: number) => MONTHS[m - 1];
export const weekdayName = (i: number, short = false) => (short ? WEEKDAYS[i].slice(0, 3) : WEEKDAYS[i]);

export function formatDate(date: LocalDate, pref: DateFormatPref = "DMY", opts: { weekday?: boolean; year?: boolean } = {}): string {
  const { y, m, d } = parseDate(date);
  const mon = MONTHS[m - 1].slice(0, 3);
  const wd = opts.weekday ? `${WEEKDAYS[weekdayOf(date)].slice(0, 3)}, ` : "";
  const yr = opts.year === false ? "" : ` ${y}`;
  if (pref === "MDY") return `${wd}${mon} ${d}${opts.year === false ? "" : `, ${y}`}`;
  if (pref === "YMD") return `${wd}${opts.year === false ? "" : `${y}-`}${pad(m)}-${pad(d)}`;
  return `${wd}${d} ${mon}${yr}`;
}

export function formatLongDate(date: LocalDate): string {
  const { y, m, d } = parseDate(date);
  return `${WEEKDAYS[weekdayOf(date)]}, ${d} ${MONTHS[m - 1]} ${y}`;
}

export function formatTime(time: LocalTime, pref: TimeFormatPref = "24h"): string {
  if (pref === "24h") return time;
  const [h, m] = time.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${pad(m)} ${suffix}`;
}

export function greetingFor(hour: number): string {
  if (hour < 5) return "Good night";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}
