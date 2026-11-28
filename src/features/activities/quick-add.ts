import { addDays, isValidLocalDate, minutesBetween, weekdayOf, type LocalDate, type LocalTime } from "@/lib/dates";
import type { ActivityInput } from "@/lib/validation/schemas";
import type { ActivitySeries, Priority, Recurrence } from "@/types";

/**
 * Quick add: turn one line such as
 *   "Gym 6-7pm every mon wed fri !high remind 15m @Fitness"
 * into an activity. Pure and deterministic, so it is unit-tested. Everything it understood is returned, so the UI can
 * show it back before anything is created and nothing is ever guessed silently.
 *
 *   time      6pm · 6:30pm · 18:00 · at 6 · 6-7pm · 18:00-19:30 · for 45m / for 2h (needs a start time)
 *   date      today · tomorrow · mon…sun (next one, today included) · next mon · 2026-12-01
 *   repeat    daily · every day · weekdays · weekly · monthly · every mon wed
 *   flags     optional · required · !critical !high !medium !low · remind 10m / 1h · no reminder · @place
 *
 * No end time means the deadline is the end of the day (the app's normal rule), not a one-hour block.
 */
export interface QuickAddContext {
  today: LocalDate;
  /** Current local time, used only to pick a sensible default start for something added today. */
  nowTime: LocalTime;
  /** Profile default, used when the line has no "remind" part. Null = none. */
  defaultReminder: number | null;
}

export interface QuickAddResult {
  /** Ready for createActivity, or null while there is no title. */
  input: ActivityInput | null;
  title: string;
  /** What the line explicitly said, so the UI can tell understood parts from defaults. */
  said: { date: boolean; time: boolean; end: boolean; recurrence: boolean; required: boolean; priority: boolean; reminder: boolean; location: boolean };
}

const DAY_WORDS = "sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?";
const DAY_INDEX: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const dayIndex = (w: string) => DAY_INDEX[w.slice(0, 3).toLowerCase()];

const pad = (n: number) => String(n).padStart(2, "0");
const hhmm = (h: number, m: number): LocalTime => `${pad(h)}:${pad(m)}`;

/** Remove the first match of `re` from `s` and return [match, rest]. */
function take(s: string, re: RegExp, accept: (m: RegExpMatchArray) => boolean = () => true): [RegExpMatchArray | null, string] {
  const m = s.match(re);
  if (!m || m.index === undefined || !accept(m)) return [null, s];
  return [m, (s.slice(0, m.index) + " " + s.slice(m.index + m[0].length)).replace(/\s+/g, " ")];
}

function to24(h: number, m: number, mer: string | undefined): LocalTime | null {
  if (m > 59) return null;
  if (mer) {
    if (h < 1 || h > 12) return null;
    const x = mer.toLowerCase();
    return hhmm(x === "pm" ? (h === 12 ? 12 : h + 12) : h === 12 ? 0 : h, m);
  }
  return h > 23 ? null : hhmm(h, m);
}

/** start + mins, or null if that would not end on the same day (an activity cannot span midnight). */
function plus(start: LocalTime, mins: number): LocalTime | null {
  const [h, m] = start.split(":").map(Number);
  const total = h * 60 + m + mins;
  return mins > 0 && total <= 23 * 60 + 59 ? hhmm(Math.floor(total / 60), total % 60) : null;
}

function roundUp(t: LocalTime): LocalTime {
  const [h, m] = t.split(":").map(Number);
  const mins = Math.min(23 * 60 + 30, Math.ceil((h * 60 + m + 1) / 15) * 15);
  return hhmm(Math.floor(mins / 60), mins % 60);
}

export function parseQuickAdd(text: string, ctx: QuickAddContext, base: Partial<ActivityInput> = {}): QuickAddResult {
  let s = ` ${text.trim()} `;
  const said = { date: false, time: false, end: false, recurrence: false, required: false, priority: false, reminder: false, location: false };
  let m: RegExpMatchArray | null;

  // location
  let location = base.location ?? "";
  [m, s] = take(s, /\s@(\S+)/);
  if (m) {
    location = m[1].replace(/_/g, " ");
    said.location = true;
  }

  // priority
  let priority: Priority = base.priority ?? "medium";
  [m, s] = take(s, /\s!(critical|crit|high|medium|med|low)\b/i);
  if (m) {
    const w = m[1].toLowerCase();
    priority = w.startsWith("crit") ? "critical" : w.startsWith("med") ? "medium" : (w as Priority);
    said.priority = true;
  }

  // required / optional
  let required = base.required ?? true;
  [m, s] = take(s, /\s(optional|opt)\b/i);
  if (m) {
    required = false;
    said.required = true;
  } else {
    [m, s] = take(s, /\s(required|req)\b/i);
    if (m) {
      required = true;
      said.required = true;
    }
  }

  // reminder
  let reminder: number | null = base.reminderMinutes !== undefined ? base.reminderMinutes : ctx.defaultReminder;
  [m, s] = take(s, /\sno\s+remind(?:er)?s?\b/i);
  if (m) {
    reminder = null;
    said.reminder = true;
  } else {
    [m, s] = take(s, /\sremind(?:er)?(?:\s+me)?\s+(\d{1,4})\s*(m|min|mins|minutes?|h|hr|hrs|hours?)?\b/i);
    if (m) {
      const n = parseInt(m[1], 10);
      reminder = m[2] && m[2].toLowerCase().startsWith("h") ? n * 60 : n;
      said.reminder = true;
    }
  }

  // recurrence
  let recurrence: Recurrence = base.recurrence ?? { freq: "none", interval: 1, weekdays: [], until: null };
  const rec = (r: Partial<Recurrence>) => {
    recurrence = { freq: "none", interval: 1, weekdays: [], until: null, ...r };
    said.recurrence = true;
  };
  [m, s] = take(s, new RegExp(`\\severy\\s+((?:${DAY_WORDS})(?:(?:\\s*,\\s*|\\s+and\\s+|\\s+)(?:${DAY_WORDS}))*)\\b`, "i"));
  if (m) {
    const days = Array.from(new Set((m[1].match(new RegExp(`\\b(?:${DAY_WORDS})\\b`, "gi")) ?? []).map(dayIndex))).sort((a, b) => a - b);
    rec({ freq: "weekly", weekdays: days });
  } else {
    const simple: Array<[RegExp, Partial<Recurrence>]> = [
      [/\s(?:daily|every\s*day)\b/i, { freq: "daily" }],
      [/\sweekdays\b/i, { freq: "weekly", weekdays: [1, 2, 3, 4, 5] }],
      [/\sweekly\b/i, { freq: "weekly" }],
      [/\smonthly\b/i, { freq: "monthly" }],
    ];
    for (const [re, r] of simple) {
      [m, s] = take(s, re);
      if (m) {
        rec(r);
        break;
      }
    }
  }

  // explicit date first, so "2026-12-01" is never mistaken for a time range
  let date: LocalDate | null = null;
  [m, s] = take(s, /\s(\d{4}-\d{2}-\d{2})\b/, (x) => isValidLocalDate(x[1]));
  if (m) {
    date = m[1];
    said.date = true;
  }

  // time range, single time, duration
  let start: LocalTime | null = null;
  let end: LocalTime | null = null;
  const range = (x: RegExpMatchArray): [LocalTime, LocalTime] | null => {
    // Needs a colon or am/pm somewhere, so "read 10-15 pages" is left alone.
    if (!(x[2] || x[3] || x[5] || x[6])) return null;
    const e = to24(+x[4], x[5] ? +x[5] : 0, x[6]);
    let st = to24(+x[1], x[2] ? +x[2] : 0, x[3] ?? x[6]);
    if (e && st && !x[3] && x[6] && minutesBetween(st, e) <= 0) st = to24(+x[1], x[2] ? +x[2] : 0, x[6].toLowerCase() === "pm" ? "am" : "pm"); // "11-1pm"
    return st && e && minutesBetween(st, e) > 0 ? [st, e] : null;
  };
  [m, s] = take(s, /\s(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:-|–|—|to)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i, (x) => range(x) !== null);
  if (m) {
    [start, end] = range(m)!;
    said.time = said.end = true;
  }
  if (!start) {
    [m, s] = take(s, /\s(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i);
    if (m) start = to24(+m[1], m[2] ? +m[2] : 0, m[3]);
    else {
      [m, s] = take(s, /\s([01]?\d|2[0-3]):([0-5]\d)\b/);
      if (m) start = hhmm(+m[1], +m[2]);
      else {
        [m, s] = take(s, /\sat\s+(\d{1,2})\b(?!:)/i);
        if (m) {
          const h = +m[1]; // bare "at 6": 1-6 reads as evening, 7-11 as morning, 12 as noon
          start = h >= 1 && h <= 6 ? to24(h, 0, "pm") : h >= 7 && h <= 11 ? to24(h, 0, "am") : h === 12 ? "12:00" : h <= 23 ? hhmm(h, 0) : null;
        }
      }
    }
    if (start) said.time = true;
  }
  [m, s] = take(s, /\sfor\s+(\d{1,3})\s*(m|min|mins|minutes?|h|hr|hrs|hours?)\b/i);
  const durationMin = m ? (m[2].toLowerCase().startsWith("h") ? +m[1] * 60 : +m[1]) : null;

  // relative / weekday dates
  if (!date) {
    [m, s] = take(s, /\s(today|tod)\b/i);
    if (m) date = ctx.today;
    else {
      [m, s] = take(s, /\s(tomorrow|tmrw|tmr)\b/i);
      if (m) date = addDays(ctx.today, 1);
      else {
        [m, s] = take(s, new RegExp(`\\s(?:(on|next)\\s+)?(${DAY_WORDS})\\b`, "i"));
        if (m) {
          const delta = (dayIndex(m[2]) - weekdayOf(ctx.today) + 7) % 7;
          date = addDays(ctx.today, delta === 0 && m[1]?.toLowerCase() === "next" ? 7 : delta);
        }
      }
    }
    if (date) said.date = true;
  }
  // an "every mon" with no date starts on the next such day
  if (!date && said.recurrence && recurrence.freq === "weekly" && recurrence.weekdays.length) {
    const wd = recurrence.weekdays;
    for (let i = 0; i < 7 && !date; i++) if (wd.includes(weekdayOf(addDays(ctx.today, i)))) date = addDays(ctx.today, i);
  }

  // title
  const title = s
    .replace(/\s+/g, " ")
    .replace(/\b(?:at|on|from|by|every|for)\s*$/i, "")
    .replace(/^\s*[-–—:,]+\s*|\s*[-–—:,]+\s*$/g, "")
    .trim() || (base.title ?? "");

  // fill defaults
  const startDate = date ?? base.startDate ?? ctx.today;
  if (!start) start = base.startTime ?? (startDate === ctx.today ? roundUp(ctx.nowTime) : "09:00");
  if (!end) {
    if (durationMin) {
      end = plus(start, durationMin); // null when it would run past midnight
      said.end = end !== null;
    } else if (base.endTime && base.startTime) {
      end = plus(start, minutesBetween(base.startTime, base.endTime)); // keeps a template's length
    } else if (!said.time) end = base.endTime ?? null;
  }

  if (!title) return { input: null, title: "", said };
  return {
    title,
    said,
    input: {
      title,
      description: base.description ?? "",
      startDate,
      startTime: start,
      endTime: end,
      location,
      priority,
      required,
      goalId: base.goalId ?? null,
      reminderMinutes: reminder,
      recurrence,
    },
  };
}

/** The reusable parts of an existing series, so "Gym" can be re-added in one step. */
export function templateFromSeries(s: ActivitySeries): Partial<ActivityInput> {
  return {
    title: s.title,
    description: s.description,
    startTime: s.startTime,
    endTime: s.endTime,
    location: s.location,
    priority: s.priority,
    required: s.required,
    goalId: s.goalId,
    reminderMinutes: s.reminderMinutes,
    recurrence: s.recurrence,
  };
}

/** Earlier activities whose title matches what is being typed, newest first, one per title. */
export function suggestTemplates(series: ActivitySeries[], query: string, limit = 4): ActivitySeries[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const seen = new Set<string>();
  const out: ActivitySeries[] = [];
  for (const s of [...series].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    const t = s.title.trim().toLowerCase();
    if (seen.has(t) || !t.includes(q)) continue;
    seen.add(t);
    out.push(s);
    if (out.length >= limit) break;
  }
  return out;
}
