/**
 * The goals digest: ONE notification per slot that lists every active goal, most serious first.
 * Pure functions (no I/O) so the ordering and wording are unit-tested.
 */
export type DigestSlot = "morning" | "evening";
export type GoalPriority = "critical" | "high" | "medium" | "low";

/** Row shape returned by the database function digest_goal_rows(). */
export interface DigestGoalRow {
  id: string;
  kind: "financial" | "personal";
  title: string;
  priority: GoalPriority;
  deadline: string | null; // YYYY-MM-DD
  currency: string | null;
  target_minor: number | string | null;
  measurement: "milestone" | "quantity" | "duration" | "completion" | null;
  target_value: number | null;
  unit: string | null;
  progress: number | string; // financial: net minor units; personal: summed progress entries
  milestones_total: number;
  milestones_done: number;
}

export const PRIORITY_RANK: Record<GoalPriority, number> = { critical: 0, high: 1, medium: 2, low: 3 };
export const PRIORITY_LABEL: Record<GoalPriority, string> = { critical: "Critical", high: "High", medium: "Medium", low: "Low" };

/** Same progress rules as the app (features/financial-goals/calc.ts and features/personal-goals/progress.ts). */
export function goalPercent(g: DigestGoalRow): number {
  const progress = Number(g.progress);
  if (g.kind === "financial") {
    const target = BigInt(g.target_minor ?? 0);
    const net = BigInt(Math.trunc(progress));
    if (target <= 0n || net <= 0n) return 0;
    const pct = (net * 100n) / target;
    return pct > 100n ? 100 : Number(pct);
  }
  switch (g.measurement) {
    case "milestone":
      return g.milestones_total ? Math.round((g.milestones_done / g.milestones_total) * 100) : 0;
    case "quantity":
    case "duration": {
      const t = g.target_value ?? 0;
      const cur = Math.max(0, progress);
      return t ? Math.min(100, Math.floor((cur / t) * 100)) : 0;
    }
    default:
      return progress >= 1 ? 100 : 0;
  }
}

/** Most serious first: priority, then nearest deadline (no deadline last), then least complete, then title. */
export function orderGoals<T extends DigestGoalRow>(rows: T[]): T[] {
  return [...rows].sort(
    (a, b) =>
      PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
      (a.deadline ?? "9999-12-31").localeCompare(b.deadline ?? "9999-12-31") ||
      goalPercent(a) - goalPercent(b) ||
      a.title.localeCompare(b.title),
  );
}

const DAY = 86_400_000;
const dayNumber = (d: string) => Math.round(Date.parse(d + "T00:00:00Z") / DAY);

export function dueText(deadline: string | null, today: string): string | null {
  if (!deadline) return null;
  const n = dayNumber(deadline) - dayNumber(today);
  if (n < 0) return `overdue by ${-n} day${n === -1 ? "" : "s"}`;
  if (n === 0) return "due today";
  if (n === 1) return "due tomorrow";
  return `due in ${n} days`;
}

export interface GoalDigest {
  title: string;
  body: string;
  count: number;
}

/** Returns null when there is nothing to say (no active goals). */
export function buildGoalDigest(rows: DigestGoalRow[], opts: { slot: DigestSlot; today: string; maxLines?: number }): GoalDigest | null {
  if (rows.length === 0) return null;
  const max = opts.maxLines ?? 10;
  const ordered = orderGoals(rows);
  const lines = ordered.slice(0, max).map((g) => {
    const due = dueText(g.deadline, opts.today);
    return `${PRIORITY_LABEL[g.priority]} · ${g.title} — ${goalPercent(g)}%${due ? ` · ${due}` : ""}`;
  });
  if (ordered.length > max) lines.push(`+${ordered.length - max} more in Grow Rich`);
  const n = ordered.length;
  const lead = opts.slot === "morning" ? "Good morning" : "Evening check-in";
  return { title: `${lead} · ${n} active goal${n === 1 ? "" : "s"}`, body: lines.join("\n"), count: n };
}
