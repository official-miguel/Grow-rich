import type { DayStatus } from "@/types";

export interface DayResult {
  date: string;
  status: DayStatus;
}

export interface ChainStats {
  currentStreak: number;
  longestStreak: number;
  greenDays: number;
  redDays: number;
  neutralDays: number;
  /** green / (green + red), as a 0–100 number; null when no scored days yet. */
  completionRate: number | null;
}

/**
 * Streaks are ALWAYS derived from daily results (never a stored counter).
 *
 * Neutral policy: a neutral day (nothing required) neither extends nor breaks a streak,
 * and is not counted as green. Pending and future days are ignored (they are undecided).
 * A red day resets the streak to zero.
 */
export function computeChainStats(results: DayResult[]): ChainStats {
  const sorted = [...results].sort((a, b) => a.date.localeCompare(b.date));
  let longest = 0;
  let run = 0;
  let green = 0;
  let red = 0;
  let neutral = 0;
  for (const r of sorted) {
    if (r.status === "green") {
      green++;
      run++;
      longest = Math.max(longest, run);
    } else if (r.status === "red") {
      red++;
      run = 0;
    } else if (r.status === "neutral") neutral++;
  }
  // `run` after the loop is the streak counted up to the latest decided day.
  const scored = green + red;
  return {
    currentStreak: run,
    longestStreak: longest,
    greenDays: green,
    redDays: red,
    neutralDays: neutral,
    completionRate: scored === 0 ? null : Math.round((green / scored) * 1000) / 10,
  };
}
