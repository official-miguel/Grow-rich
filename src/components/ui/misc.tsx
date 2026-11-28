"use client";

import { motion, useReducedMotion } from "framer-motion";
import { useEffect, useRef, useState, type HTMLAttributes, type ReactNode } from "react";
import { cn } from "@/lib/cn";

export function Card({ className, children, interactive, ...rest }: HTMLAttributes<HTMLDivElement> & { interactive?: boolean }) {
  return (
    <div
      className={cn("rounded-2xl border border-line bg-elevated shadow-card", interactive && "transition-all duration-150 hover:border-muted/50 hover:shadow-float cursor-pointer", className)}
      {...rest}
    >
      {children}
    </div>
  );
}

export type Tone = "neutral" | "success" | "danger" | "warning" | "accent";
const tones: Record<Tone, string> = {
  neutral: "bg-surface text-muted",
  success: "bg-success/12 text-success",
  danger: "bg-danger/12 text-danger",
  warning: "bg-warning/14 text-warning",
  accent: "bg-accent/12 text-accent-ink",
};

export function Badge({ tone = "neutral", children, icon, className }: { tone?: Tone; children: ReactNode; icon?: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-label font-medium", tones[tone], className)}>
      {icon}
      {children}
    </span>
  );
}

export function ProgressBar({ value, tone = "accent", label, height = 8 }: { value: number; tone?: "accent" | "success" | "danger" | "warning"; label: string; height?: number }) {
  const reduce = useReducedMotion();
  const pct = Math.max(0, Math.min(100, value));
  const color = { accent: "bg-accent", success: "bg-success", danger: "bg-danger", warning: "bg-warning" }[tone];
  return (
    <div role="progressbar" aria-label={label} aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} className="w-full overflow-hidden rounded-full bg-line/70" style={{ height }}>
      <motion.div className={cn("h-full rounded-full", color)} initial={false} animate={{ width: `${pct}%` }} transition={{ duration: reduce ? 0 : 0.5, ease: [0.2, 0.8, 0.2, 1] }} />
    </div>
  );
}

export function Ring({ value, size = 56, stroke = 6, children, label, tone = "accent", onInk }: { value: number; size?: number; stroke?: number; children?: ReactNode; label: string; tone?: "accent" | "success"; /** Draw for a dark (ink) surface: pale track, lime arc, white text. */ onInk?: boolean }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div role="progressbar" aria-label={label} aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={onInk ? "rgb(255 255 255 / 0.2)" : "rgb(var(--line))"} strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={onInk ? "#32CD32" : tone === "success" ? "rgb(var(--success))" : "rgb(var(--accent))"}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct / 100)}
          style={{ transition: "stroke-dashoffset 500ms cubic-bezier(.2,.8,.2,1)" }}
        />
      </svg>
      <div className={cn("absolute inset-0 flex items-center justify-center text-label font-semibold tabular", onInk && "text-white")}>{children}</div>
    </div>
  );
}

export function EmptyState({ icon, title, description, action, compact }: { icon: ReactNode; title: string; description?: string; action?: ReactNode; compact?: boolean }) {
  return (
    <div className={cn("flex flex-col items-center justify-center text-center", compact ? "gap-2 py-6" : "gap-3 py-12")}>
      <div className={cn("flex items-center justify-center rounded-full bg-surface text-muted", compact ? "h-10 w-10" : "h-14 w-14")}>{icon}</div>
      <div className="max-w-xs">
        <p className="text-body font-semibold">{title}</p>
        {description && <p className="mt-0.5 text-body text-muted">{description}</p>}
      </div>
      {action}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton", className)} aria-hidden />;
}

export function PageSkeleton() {
  return (
    <div className="space-y-6 p-6" role="status" aria-label="Loading">
      <Skeleton className="h-9 w-64" />
      <div className="grid gap-4 md:grid-cols-3">
        <Skeleton className="h-32" />
        <Skeleton className="h-32" />
        <Skeleton className="h-32" />
      </div>
      <Skeleton className="h-64" />
    </div>
  );
}

/** Minimal accessible dropdown menu. */
export function Menu({ trigger, items, align = "end" }: { trigger: (p: { onClick: () => void; "aria-expanded": boolean; "aria-haspopup": "menu" }) => ReactNode; items: { label: string; icon?: ReactNode; onSelect: () => void; danger?: boolean; disabled?: boolean }[]; align?: "start" | "end" }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const btns = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])') ?? []);
        const i = btns.indexOf(document.activeElement as HTMLButtonElement);
        btns[(i + (e.key === "ArrowDown" ? 1 : -1) + btns.length) % btns.length]?.focus();
      }
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div className="relative" ref={ref}>
      {trigger({ onClick: () => setOpen((o) => !o), "aria-expanded": open, "aria-haspopup": "menu" })}
      {open && (
        <div role="menu" className={cn("absolute z-50 mt-1 min-w-[190px] rounded-xl border border-line bg-elevated p-1 shadow-float", align === "end" ? "right-0" : "left-0")}>
          {items.map((it) => (
            <button
              key={it.label}
              role="menuitem"
              disabled={it.disabled}
              onClick={() => {
                setOpen(false);
                it.onSelect();
              }}
              className={cn("flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-body hover:bg-surface disabled:opacity-40 md:py-2", it.danger && "text-danger")}
            >
              {it.icon}
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
