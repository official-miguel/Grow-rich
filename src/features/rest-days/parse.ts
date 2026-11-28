import { parseQuickAdd, type QuickAddContext } from "@/features/activities/quick-add";
import type { LocalDate } from "@/lib/dates";
import type { RestReason } from "@/types";

export interface ParsedRestDay {
  date: LocalDate;
  reason: RestReason;
  /** Whether the line named a day ("tomorrow", "fri", a date). Without one it means today. */
  saidDate: boolean;
}

/**
 * Quick add also understands rest days: "rest day tomorrow", "sick day", "day off fri", "travel day 2026-12-02".
 * Returns null for anything else, so a normal activity such as "Rest and recover" is never mistaken for one.
 */
export function parseRestDay(text: string, ctx: QuickAddContext): ParsedRestDay | null {
  const m = text.trim().match(/^(?:take (?:a |an )?)?(?:(rest|sick|travel|holiday|vacation) day|day off)\b\s*(.*)$/i);
  if (!m) return null;
  const word = (m[1] ?? "rest").toLowerCase();
  const reason: RestReason = word === "sick" ? "sick" : word === "travel" ? "travel" : word === "holiday" || word === "vacation" ? "other" : "rest";
  // Reuse the quick-add date words by parsing the remainder as a throwaway activity title.
  const parsed = parseQuickAdd(`rest ${m[2]}`, ctx);
  const saidDate = parsed.said.date;
  return { date: saidDate && parsed.input ? parsed.input.startDate : ctx.today, reason, saidDate };
}
