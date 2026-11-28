/**
 * "Your day is at risk": sent once per local day, at the user's chosen evening time, only while required activities
 * are still open. Pure wording/ordering (no I/O) so it is unit-tested.
 */
export interface RiskItemRow {
  title: string;
  start_time: string;
  end_time: string | null;
  deadline_at: string; // ISO instant
  streak: number | string;
}

export interface DayRisk {
  title: string;
  body: string;
  count: number;
}

/** `fmt` renders an instant as a clock time in the user's timezone and 12h/24h preference. */
export function buildDayRisk(rows: RiskItemRow[], fmt: (iso: string) => string, maxLines = 5): DayRisk | null {
  if (rows.length === 0) return null;
  const ordered = [...rows].sort((a, b) => Date.parse(a.deadline_at) - Date.parse(b.deadline_at) || a.title.localeCompare(b.title));
  const n = ordered.length;
  const streak = Math.max(0, Number(ordered[0].streak) || 0);
  const lines = ordered.slice(0, maxLines).map((r) => `• ${r.title} — ${r.end_time ? `by ${fmt(r.deadline_at)}` : "by midnight"}`);
  if (n > maxLines) lines.push(`+${n - maxLines} more`);
  lines.push(streak > 0 ? `Your ${streak}-day chain breaks if ${n === 1 ? "it stays" : "they stay"} open tonight.` : `Finish ${n === 1 ? "it" : "them"} to keep today green.`);
  return { title: `${n} required ${n === 1 ? "activity" : "activities"} still open today`, body: lines.join("\n"), count: n };
}
