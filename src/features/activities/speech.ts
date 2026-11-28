/**
 * Turns what a speech recogniser typed ("add a task called gym tomorrow at six thirty p.m. every Monday and Friday,
 * high priority, remind me fifteen minutes before") into the quick-add line the parser understands
 * ("Gym tomorrow at 6:30pm every Monday and Friday !high remind 15 minutes"). Pure, so it is tested.
 *
 * It only rewrites things that are unmistakably time, length, reminder, priority or repeat words. Number words are left alone
 * anywhere else, so "call one client" stays "call one client".
 */
const UNITS: Record<string, number> = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50 };
const ONES = "one|two|three|four|five|six|seven|eight|nine";
// longest first, so "fifteen" is never read as "five"
const NUM = `(?:(?:${Object.keys(TENS).join("|")})(?:[\\s-](?:${ONES}))?|${Object.keys(UNITS).sort((a, b) => b.length - a.length).join("|")})`;
const DIGITS_OR_NUM = `(?:\\d{1,2}|${NUM})`;

function toNumber(w: string): number {
  const t = w.toLowerCase().trim();
  if (/^\d+$/.test(t)) return Number(t);
  return t.split(/[\s-]+/).reduce((n, p) => n + (UNITS[p] ?? TENS[p] ?? 0), 0);
}
const pad = (n: number) => String(n).padStart(2, "0");

const DAYS = "sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat";

export function normalizeSpeech(raw: string): string {
  let s = ` ${raw.replace(/\s+/g, " ").trim()} `;
  const re = (src: string) => new RegExp(src, "gi");

  // sentence openers
  s = s.replace(re("^ (?:please )?(?:add|create|schedule|new) (?:an? |the )?(?:activity|task|event|reminder) (?:called |named |to |for )?"), " ");
  s = s.replace(re("^ (?:please )?remind me to "), " ");

  // dotted meridiems: "6 p.m." / "6 P M" -> "6pm"
  s = s.replace(re("(\\d|\\b(?:" + [...Object.keys(UNITS), ...Object.keys(TENS)].join("|") + ")\\b)\\s*([ap])\\.?\\s?m\\b\\.?"), (_m, a: string, p: string) => `${a}${/\d/.test(a) ? "" : " "}${p.toLowerCase()}m`);

  // "half past six" / "quarter past six" / "quarter to seven" -> clock times
  s = s.replace(re(`\\b(half|quarter) past (${DIGITS_OR_NUM})\\b`), (_m, w: string, h: string) => `${toNumber(h)}:${w.toLowerCase() === "half" ? "30" : "15"}`);
  s = s.replace(re(`\\bquarter to (${DIGITS_OR_NUM})\\b`), (_m, h: string) => `${((toNumber(h) + 10) % 12) + 1}:45`);

  // "six thirty pm", "6 30 pm", "six oh five pm" -> 6:30pm / 6:05pm
  s = s.replace(re(`\\b(${DIGITS_OR_NUM})(?:\\s+(?:oh|zero)\\s+(${ONES})|[\\s:]+(${NUM}|\\d{2}))\\s*(am|pm)\\b`), (m, h: string, oh: string | undefined, mins: string | undefined, mer: string) => {
    const min = oh !== undefined ? toNumber(oh) : toNumber(mins ?? "0");
    const hour = toNumber(h);
    return hour >= 1 && hour <= 12 && min <= 59 ? `${hour}:${pad(min)}${mer.toLowerCase()}` : m;
  });
  // "six pm" -> 6pm
  s = s.replace(re(`\\b(${NUM})\\s*(am|pm)\\b`), (_m, h: string, mer: string) => `${toNumber(h)}${mer.toLowerCase()}`);
  // "six o'clock" -> 6
  s = s.replace(re(`\\b(${DIGITS_OR_NUM})\\s+o'?\\s?clock\\b`), (_m, h: string) => String(toNumber(h)));
  // "at six" -> "at 6" (only straight after "at", followed by the end or a keyword)
  s = s.replace(re(`\\bat (${NUM})(?= (?:tomorrow|today|tonight|every|daily|weekly|monthly|for|optional|required|remind|high|low|critical)\\b|[ ,.]*$)`), (_m, h: string) => `at ${toNumber(h)}`);

  // lengths: "for forty five minutes", "for an hour", "for half an hour", "for an hour and a half"
  s = s.replace(re("\\bfor (?:an?|one) hour and a half\\b"), "for 90 minutes");
  s = s.replace(re("\\bfor (?:half an hour|half hour|a half hour)\\b"), "for 30 minutes");
  s = s.replace(re("\\bfor (?:an?|one) hour\\b"), "for 1 hour");
  s = s.replace(re(`\\b(${NUM})\\s+(minutes?|mins?|hours?|hrs?)\\b`), (_m, n: string, u: string) => `${toNumber(n)} ${u}`);

  // reminders
  s = s.replace(re("\\b(?:without|no) (?:a )?remind(?:er|ers)?\\b"), "no reminder");
  s = s.replace(re("\\b(?:set (?:a )?)?remind(?:er)?(?: me)?(?: for)? (?:an|a|one) hour(?: before| earlier| ahead| in advance)?"), "remind 1 hour");
  s = s.replace(re("\\b(?:set (?:a )?)?remind(?:er)?(?: me)?(?: for)? (\\d{1,4}) (minutes?|mins?|hours?|hrs?)(?: before| earlier| ahead| in advance)?"), (_m, n: string, u: string) => `remind ${n} ${u}`);

  // priority and optional
  s = s.replace(re("\\b(urgent|critical) priority\\b|\\bpriority (?:is )?(?:urgent|critical)\\b|\\bmark (?:it )?(?:as )?(?:urgent|critical)\\b"), "!critical");
  s = s.replace(re("\\b(high|medium|low) priority\\b|\\bpriority (?:is )?(high|medium|low)\\b"), (_m, a: string | undefined, b: string | undefined) => `!${(a ?? b ?? "").toLowerCase()}`);
  s = s.replace(re("\\b(?:not required|isn'?t required|is not required|nice to have)\\b"), "optional");

  // repeats
  s = s.replace(re("\\bevery weekday\\b"), "weekdays");
  s = s.replace(re("\\bevery (?:day|morning|evening|night|afternoon)\\b"), "daily");
  s = s.replace(re("\\bevery week\\b(?!\\s*(?:on )?(?:" + DAYS + "))"), "weekly");
  s = s.replace(re("\\bevery month\\b"), "monthly");
  s = s.replace(re("\\b(?:on )?(" + DAYS + ")[a-z]*s\\b(?=[ ,.]|$)"), (_m, d: string) => `every ${d}`); // "on Mondays" -> "every mon"

  // relative day words the parser knows
  s = s.replace(re("\\b(?:tonight|this (?:morning|afternoon|evening))\\b"), "today");

  // tidy: stray punctuation, doubled spaces, leading/trailing glue, capital first letter
  s = s.replace(/[.,;]+(?=\s|$)/g, " ").replace(/\s+/g, " ").trim();
  s = s.replace(/\b(?:at|on|for|and)\s*$/i, "").trim();
  return s ? s[0].toUpperCase() + s.slice(1) : "";
}
