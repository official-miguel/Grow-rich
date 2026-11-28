"use client";

import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** Small tracked mono label above a heading. */
export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("eyebrow text-muted", className)}>{children}</p>;
}

/** "Today ........ See all". */
export function SectionHeader({ title, href, action = "See all", onAction }: { title: string; href?: string; action?: string; onAction?: () => void }) {
  return (
    <div className="mb-3 flex items-end justify-between gap-3">
      <h2 className="text-[20px] font-bold leading-7 tracking-tight">{title}</h2>
      {href ? (
        <Link href={href} className="text-body font-semibold text-accent-ink hover:underline">
          {action}
        </Link>
      ) : onAction ? (
        <button type="button" onClick={onAction} className="text-body font-semibold text-accent-ink hover:underline">
          {action}
        </button>
      ) : null}
    </div>
  );
}

/** The brand's per-service accent colours, used as soft tints. */
export const TINT = { blue: "#2E6BFF", cyan: "#00C2D1", violet: "#7C5CFF", magenta: "#FF3EA5", amber: "#FFB020", lime: "#1C7F1C" } as const;

export interface JumpItem {
  href: string;
  label: string;
  icon: LucideIcon;
  tint: string;
  /** A small dot, e.g. something needs attention. */
  dot?: boolean;
}

/** A row of round shortcuts, like "Shop by hair type": scrolls sideways on a phone. */
export function JumpChips({ items, className }: { items: JumpItem[]; className?: string }) {
  return (
    <ul className={cn("hide-scrollbar -mx-4 flex gap-4 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0", className)}>
      {items.map((it) => (
        <li key={it.href} className="shrink-0">
          <Link href={it.href} className="group flex w-[72px] flex-col items-center gap-1.5">
            <span
              className="relative flex h-16 w-16 items-center justify-center rounded-full ring-2 ring-transparent transition-all group-hover:ring-current group-active:scale-95"
              style={{ background: `${it.tint}1F`, color: it.tint }}
            >
              <it.icon className="h-6 w-6" aria-hidden />
              {it.dot && <span className="absolute right-1 top-1 h-3 w-3 rounded-full border-2 border-bg bg-danger" aria-label="Needs attention" />}
            </span>
            <span className="text-center text-label font-medium text-fg">{it.label}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** A mono pill sitting on an image-like card, e.g. "ON TRACK". */
export function TagPill({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("eyebrow inline-flex items-center rounded-full bg-white/95 px-2.5 py-1 text-[10px] tracking-[0.14em] text-[#0A0A0A]", className)}>{children}</span>;
}
