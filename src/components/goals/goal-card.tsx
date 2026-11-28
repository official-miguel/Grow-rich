"use client";

import type { ReactNode } from "react";
import { Eyebrow, TagPill } from "@/components/ui/app-bits";
import { ProgressBar, Ring } from "@/components/ui/misc";
import { cn } from "@/lib/cn";

export const FINANCIAL_GRADIENT = "from-[#0A0A0A] via-[#0E3B14] to-[#1C7F1C]";
export const PERSONAL_GRADIENT = "from-[#0A0A0A] via-[#2A1F66] to-[#7C5CFF]";

/**
 * A goal as an app card: a dark gradient top with a tag and a progress ring, then the details.
 * `fluid` fills its grid cell; otherwise it is a fixed-width card for a sideways carousel.
 */
export function GoalCard({
  tag,
  eyebrow,
  title,
  line,
  percent,
  gradient,
  onClick,
  badges,
  footer,
  fluid,
  kindIcon,
}: {
  tag: string;
  eyebrow: string;
  title: string;
  line: string;
  percent: number;
  gradient: string;
  onClick: () => void;
  /** Small badges (priority, pinned…) shown under the title. */
  badges?: ReactNode;
  footer?: ReactNode;
  fluid?: boolean;
  /** A small round icon top-right that says what kind of goal this is. */
  kindIcon?: ReactNode;
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onClick())}
      className={cn(
        "group cursor-pointer overflow-hidden rounded-3xl border border-line bg-elevated text-left shadow-card outline-none transition-shadow hover:shadow-float focus-visible:ring-2 focus-visible:ring-accent-ink",
        fluid ? "w-full" : "w-[272px] shrink-0 snap-start lg:w-full",
      )}
    >
      <div className={cn("relative h-[112px] bg-gradient-to-br p-3.5", gradient)}>
        <span className="ink-fx" aria-hidden />
        <TagPill className="relative z-10">{tag}</TagPill>
        {kindIcon && <span className="absolute right-3.5 top-3.5 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-white">{kindIcon}</span>}
        <div className="absolute bottom-3 right-3.5 z-10">
          <Ring value={percent} size={56} stroke={5} label={`${title} progress`} onInk>
            {percent}%
          </Ring>
        </div>
      </div>
      <div className="p-4">
        <Eyebrow className="truncate">{eyebrow}</Eyebrow>
        <p className="mt-1 truncate text-[17px] font-bold leading-6 tracking-tight">{title}</p>
        <p className="mt-0.5 text-label text-muted tabular">{line}</p>
        <div className="mt-3">
          <ProgressBar value={percent} label={`${title} progress`} height={6} />
        </div>
        {badges && <div className="mt-3 flex flex-wrap gap-1">{badges}</div>}
        {footer}
      </div>
    </div>
  );
}
