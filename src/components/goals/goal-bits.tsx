"use client";

import { Badge, type Tone } from "@/components/ui/misc";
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
