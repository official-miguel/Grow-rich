"use client";

import { Badge, type Tone } from "@/components/ui/misc";
import type { GoalPace } from "@/features/financial-goals/calc";
import type { Priority } from "@/types";
import { Flame, ArrowUp, Minus, ArrowDown } from "lucide-react";

const map: Record<Priority, { tone: Tone; icon: React.ReactNode; label: string }> = {
  critical: { tone: "danger", icon: <Flame className="h-3 w-3" />, label: "Critical" },
  high: { tone: "warning", icon: <ArrowUp className="h-3 w-3" />, label: "High" },
  medium: { tone: "accent", icon: <Minus className="h-3 w-3" />, label: "Medium" },
  low: { tone: "neutral", icon: <ArrowDown className="h-3 w-3" />, label: "Low" },
};

export function PriorityBadge({ priority }: { priority: Priority }) {
  const m = map[priority];
  return (
    <Badge tone={m.tone} icon={m.icon}>
      {m.label}
    </Badge>
  );
}

/** One plain sentence on where a savings goal stands against its date, from the ledger only. */
export function PaceNote({ pace, fmt, fmtDate, className }: { pace: GoalPace; fmt: (minor: number) => string; fmtDate: (d: string) => string; className?: string }) {
  let tone: Tone = "neutral";
  let label = "";
  let text = "";
  switch (pace.status) {
    case "reached":
      return null;
    case "no_deadline":
      if (pace.recentPerWeekMinor <= 0) return null;
      label = "Saving";
      text = `About ${fmt(pace.recentPerWeekMinor)} a week${pace.projectedDate ? `, done around ${fmtDate(pace.projectedDate)}` : ""}.`;
      break;
    case "overdue":
      tone = "danger";
      label = "Past date";
      text = "Add money or move the target date.";
      break;
    case "on_track":
      tone = "success";
      label = "On track";
      text = `You're saving ${fmt(pace.recentPerWeekMinor)} a week; ${fmt(pace.neededPerWeekMinor ?? 0)} a week is enough.`;
      break;
    case "behind":
      tone = "warning";
      label = "Behind";
      text = pace.recentPerWeekMinor > 0 ? `Needs ${fmt(pace.neededPerWeekMinor ?? 0)} a week; you're at ${fmt(pace.recentPerWeekMinor)}.` : `Needs ${fmt(pace.neededPerWeekMinor ?? 0)} a week to land on the date.`;
      break;
  }
  return (
    <p className={className ?? "flex flex-wrap items-center gap-2 text-label text-muted"}>
      <Badge tone={tone}>{label}</Badge>
      <span>{text}</span>
    </p>
  );
}
