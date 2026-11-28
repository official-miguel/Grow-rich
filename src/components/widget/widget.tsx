"use client";

import { motion, useReducedMotion } from "framer-motion";
import { CalendarCheck, ChevronRight, Flame, GripHorizontal, Maximize2, Minus, PictureInPicture2, Plus, Target } from "lucide-react";
import { closePopOut, openPopOut, useCanPopOut, usePopOutOpen } from "./popout";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ActivityRow, useCompleteHandler, useOccurrenceStatus } from "@/components/activities/activity-row";
import { STATUS_META } from "@/components/consistency/chain-calendar";
import { useUI } from "@/components/layout/ui-context";
import { Button, IconButton } from "@/components/ui/button";
import { Badge, ProgressBar, Ring } from "@/components/ui/misc";
import { Segmented } from "@/components/ui/form";
import { useApp, type AppView } from "@/hooks/use-app";
import { useDashboard, type Dashboard } from "@/hooks/use-dashboard";
import { setWidgetPrefs, useWidgetPrefs } from "@/hooks/use-widget-prefs";
import { evaluateRange } from "@/lib/services/consistency-service";
import { addDays, greetingFor } from "@/lib/dates";
import { WIDGET_DIMENSIONS } from "@/lib/store/store";
import { cn } from "@/lib/cn";
import type { WidgetSize } from "@/types";

export const WIDGET_LIMITS = { minW: 300, maxW: 560, minH: 200, maxH: 780 };
const MARGIN = 16;
type Tier = WidgetSize;

/** Content tier follows the actual height, so free-form resizing always shows a sensible layout. */
export function tierOf(h: number): Tier {
  return h < 330 ? "small" : h < 570 ? "medium" : "large";
}

function useViewport() {
  const [vp, setVp] = useState({ w: 1280, h: 800 });
  useLayoutEffect(() => {
    const on = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    on();
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return vp;
}

export function clampRect(x: number, y: number, w: number, h: number, vw: number, vh: number) {
  const cw = Math.min(Math.max(w, WIDGET_LIMITS.minW), Math.min(WIDGET_LIMITS.maxW, vw - MARGIN * 2));
  const ch = Math.min(Math.max(h, WIDGET_LIMITS.minH), Math.min(WIDGET_LIMITS.maxH, vh - MARGIN * 2));
  return { x: Math.min(Math.max(x, MARGIN / 2), Math.max(MARGIN / 2, vw - cw - MARGIN / 2)), y: Math.min(Math.max(y, MARGIN / 2), Math.max(MARGIN / 2, vh - ch - MARGIN / 2)), w: cw, h: ch };
}

export function FloatingWidget({ onExpand }: { onExpand: () => void }) {
  const app = useApp();
  const [prefs] = useWidgetPrefs();
  const vp = useViewport();
  const reduce = useReducedMotion();
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  const resize = useRef<{ sx: number; sy: number; w: number; h: number } | null>(null);
  const [live, setLive] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const mobile = vp.w < 640;
  const canPop = useCanPopOut();
  const popped = usePopOutOpen();

  const base = clampRect(prefs.x ?? vp.w - prefs.w - 24, prefs.y ?? vp.h - prefs.h - 24, prefs.w, prefs.h, vp.w, vp.h);
  const rect = live ?? base;

  const onDragStart = (e: React.PointerEvent) => {
    if (mobile || (e.target as HTMLElement).closest("button,a,input,select")) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { dx: e.clientX - rect.x, dy: e.clientY - rect.y };
  };
  const onDragMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    setLive(clampRect(e.clientX - drag.current.dx, e.clientY - drag.current.dy, rect.w, rect.h, vp.w, vp.h));
  };
  const endDrag = () => {
    if (drag.current && live) setWidgetPrefs({ x: live.x, y: live.y });
    drag.current = null;
    setLive(null);
  };
  const onDragKey = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 40 : 12;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) return;
    e.preventDefault();
    const r = clampRect(rect.x + d[0], rect.y + d[1], rect.w, rect.h, vp.w, vp.h);
    setWidgetPrefs({ x: r.x, y: r.y });
  };

  const onResizeStart = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    resize.current = { sx: e.clientX, sy: e.clientY, w: rect.w, h: rect.h };
    e.stopPropagation();
  };
  const onResizeMove = (e: React.PointerEvent) => {
    if (!resize.current) return;
    const r = resize.current;
    setLive(clampRect(rect.x, rect.y, r.w + e.clientX - r.sx, r.h + e.clientY - r.sy, vp.w, vp.h));
  };
  const endResize = () => {
    if (resize.current && live) setWidgetPrefs({ w: live.w, h: live.h, x: live.x, y: live.y, size: tierOf(live.h) });
    resize.current = null;
    setLive(null);
  };

  const setSize = useCallback((size: WidgetSize) => {
    const d = WIDGET_DIMENSIONS[size];
    setWidgetPrefs({ size, w: d.w, h: d.h });
  }, []);

  if (!app) return null;
  const tier = tierOf(rect.h);

  const style: React.CSSProperties = mobile
    ? { left: 8, right: 8, bottom: 8, height: prefs.collapsed ? 64 : Math.min(rect.h, vp.h - 24) }
    : prefs.collapsed
      ? { left: Math.min(Math.max(rect.x, 8), vp.w - 296), top: Math.min(Math.max(rect.y, 8), vp.h - 72), width: 288, height: 64 }
      : { left: rect.x, top: rect.y, width: rect.w, height: rect.h };

  return (
    <motion.section
      layout={false}
      role="complementary"
      aria-label="Grow Rich widget"
      initial={reduce ? false : { opacity: 0, scale: 0.96, y: 12 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
      className="fixed z-40 flex flex-col overflow-hidden rounded-2xl border border-line bg-elevated shadow-float"
      style={{ ...style, transition: live ? "none" : "height 200ms ease, width 200ms ease" }}
      data-testid="widget"
      data-tier={tier}
    >
      {prefs.collapsed ? (
        <CollapsedBar app={app} onOpen={() => setWidgetPrefs({ collapsed: false })} onExpand={onExpand} />
      ) : (
        <>
          <header
            className={cn("flex shrink-0 items-center gap-1 px-3 pt-2 pb-1 select-none", !mobile && "cursor-grab active:cursor-grabbing touch-none")}
            onPointerDown={onDragStart}
            onPointerMove={onDragMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          >
            <button
              aria-label="Move widget (use arrow keys)"
              onKeyDown={onDragKey}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-surface max-sm:hidden"
              tabIndex={0}
            >
              <GripHorizontal className="h-4 w-4" />
            </button>
            <div className="min-w-0 flex-1 px-1">
              <p className="truncate text-label font-semibold uppercase tracking-wide text-muted">
                {app.fmtDate(app.today, { weekday: true, year: false })}
                {app.state.isDemo && <span className="ml-2 rounded bg-warning/15 px-1 text-warning">DEMO</span>}
              </p>
            </div>
            <Segmented
              size="sm"
              label="Widget size"
              value={tier}
              onChange={setSize}
              options={[
                { value: "small", label: "S", aria: "Small" },
                { value: "medium", label: "M", aria: "Medium" },
                { value: "large", label: "L", aria: "Large" },
              ]}
            />
            {canPop && (
              <IconButton size="sm" label={popped ? "Close pop-out window" : "Pop out as a floating window"} onClick={() => (popped ? closePopOut() : void openPopOut())}>
                <PictureInPicture2 className="h-4 w-4" />
              </IconButton>
            )}
            <IconButton size="sm" label="Minimize widget" onClick={() => setWidgetPrefs({ collapsed: true })}>
              <Minus className="h-4 w-4" />
            </IconButton>
            <IconButton size="sm" label="Open full workspace" onClick={onExpand}>
              <Maximize2 className="h-4 w-4" />
            </IconButton>
          </header>
          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-4 pb-4">
            <WidgetBody app={app} tier={tier} />
          </div>
          {!mobile && (
            <div
              role="separator"
              aria-label="Resize widget"
              aria-orientation="horizontal"
              onPointerDown={onResizeStart}
              onPointerMove={onResizeMove}
              onPointerUp={endResize}
              onPointerCancel={endResize}
              className="absolute bottom-0 right-0 h-5 w-5 cursor-nwse-resize touch-none"
              data-testid="widget-resize"
            >
              <svg viewBox="0 0 20 20" className="h-5 w-5 text-muted/60" aria-hidden>
                <path d="M16 6 6 16M16 11l-5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </div>
          )}
        </>
      )}
    </motion.section>
  );
}

function CollapsedBar({ app, onOpen, onExpand }: { app: AppView; onOpen: () => void; onExpand: () => void }) {
  const d = useDashboard(app);
  return (
    <div className="flex h-full items-center gap-2 px-3">
      <button onClick={onOpen} aria-label="Expand widget" className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <Ring value={d.percent} size={40} stroke={5} label="Today's progress" tone={d.percent === 100 ? "success" : "accent"}>
          <span className="text-[10px]">{d.done}/{d.total}</span>
        </Ring>
        <div className="min-w-0">
          <p className="truncate text-body font-medium">{d.next ? d.next.title : d.total ? "All done for today" : "Day is open"}</p>
          <p className="text-label text-muted tabular">{d.next ? `${app.fmtTime(d.next.startTime)}${d.next.date !== app.today ? " · " + app.fmtDate(d.next.date, { year: false }) : ""}` : `${d.stats.currentStreak}-day streak`}</p>
        </div>
      </button>
      <IconButton size="sm" label="Open full workspace" onClick={onExpand}>
        <Maximize2 className="h-4 w-4" />
      </IconButton>
    </div>
  );
}

// ---------------------------------------------------------------- body

export function WidgetBody({ app, tier }: { app: AppView; tier: Tier }) {
  const d = useDashboard(app);
  const ui = useUI();
  return (
    <div className="space-y-4">
      {tier === "large" && (
        <div>
          <h2 className="text-section">
            {greetingFor(app.hour)}
            {app.state.profile.displayName ? `, ${app.state.profile.displayName.split(" ")[0]}` : ""}
          </h2>
          <p className="text-body text-muted">{d.total ? `${d.done} of ${d.total} done today` : "Your day is open."}</p>
        </div>
      )}
      {tier !== "small" && <DailyProgress d={d} />}
      {tier === "small" ? <NextBlock app={app} d={d} /> : <Timeline app={app} d={d} tier={tier} />}
      <GoalBlock app={app} d={d} />
      {tier !== "small" && <ChainBlock app={app} d={d} large={tier === "large"} />}
      {tier === "large" && (
        <Button className="w-full" icon={<Plus className="h-4 w-4" />} onClick={() => ui.openActivityForm({ mode: "create" })}>
          Quick add activity
        </Button>
      )}
      {tier === "small" && (
        <button onClick={() => ui.openActivityForm({ mode: "create" })} className="flex w-full items-center justify-center gap-1 rounded-xl py-2 text-body text-accent hover:bg-accent/8">
          <Plus className="h-4 w-4" /> Add activity
        </button>
      )}
    </div>
  );
}

function DailyProgress({ d }: { d: Dashboard }) {
  return (
    <div className="flex items-center gap-3">
      <Ring value={d.percent} size={52} label="Today's completion" tone={d.percent === 100 ? "success" : "accent"}>
        {d.percent}%
      </Ring>
      <div>
        <p className="text-body font-semibold">{d.total === 0 ? "Nothing scheduled" : d.percent === 100 ? "All done" : `${d.total - d.done} left today`}</p>
        <p className="text-label text-muted tabular">{d.done} of {d.total} completed</p>
      </div>
    </div>
  );
}

function NextBlock({ app, d }: { app: AppView; d: Dashboard }) {
  const ui = useUI();
  const o = d.next;
  const status = o ? useOccurrenceStatus(app, o) : null; // eslint-disable-line react-hooks/rules-of-hooks
  const complete = useCompleteHandler(app, "widget");
  if (!o) {
    return (
      <div className="rounded-xl bg-surface p-3">
        <p className="text-label font-medium uppercase tracking-wide text-muted">Next up</p>
        <p className="mt-1 text-body">{d.total ? "You're all clear for today. ✨" : "Your day is open."}</p>
      </div>
    );
  }
  return (
    <div className="rounded-xl bg-surface p-3">
      <p className="text-label font-medium uppercase tracking-wide text-muted">{status === "in_progress" ? "Now" : "Next up"}</p>
      <div className="mt-1 flex items-center gap-3">
        <button onClick={() => ui.openActivity(o.id)} className="min-w-0 flex-1 text-left">
          <span className="block truncate text-body font-semibold">{o.title}</span>
          <span className="text-label text-muted tabular">
            {o.date !== app.today && `${app.fmtDate(o.date, { year: false })} · `}
            {app.fmtTime(o.startTime)}
            {o.endTime && ` – ${app.fmtTime(o.endTime)}`}
          </span>
        </button>
        {o.date === app.today && (
          <Button size="sm" icon={<CalendarCheck className="h-4 w-4" />} onClick={() => complete(o)} aria-label={`Complete ${o.title}`}>
            Done
          </Button>
        )}
      </div>
    </div>
  );
}

function Timeline({ app, d, tier }: { app: AppView; d: Dashboard; tier: Tier }) {
  const ui = useUI();
  if (d.todays.length === 0) {
    return (
      <div className="rounded-xl bg-surface p-4 text-center">
        <p className="text-body font-medium">Your day is open.</p>
        <button onClick={() => ui.openActivityForm({ mode: "create" })} className="mt-1 text-body text-accent hover:underline">
          Add your first activity
        </button>
      </div>
    );
  }
  return (
    <ul className="-mx-2 space-y-0.5" aria-label="Today's activities">
      {d.todays.slice(0, tier === "medium" ? 6 : 20).map((o) => (
        <li key={o.id}>
          <ActivityRow app={app} o={o} compact method="widget" highlight={d.next?.id === o.id} />
        </li>
      ))}
      {tier === "medium" && d.todays.length > 6 && <li className="px-2 text-label text-muted">+{d.todays.length - 6} more in the full view</li>}
    </ul>
  );
}

function GoalBlock({ app, d }: { app: AppView; d: Dashboard }) {
  const ui = useUI();
  if (!d.goal || !d.goalProgress) {
    return (
      <button onClick={() => ui.openFinancialForm()} className="flex w-full items-center gap-3 rounded-xl border border-dashed border-line p-3 text-left hover:bg-surface">
        <Target className="h-5 w-5 shrink-0 text-muted" aria-hidden />
        <span className="text-body text-muted">Give your next big purchase a destination.</span>
      </button>
    );
  }
  const cur = d.goal.currency!;
  const p = d.goalProgress;
  return (
    <button onClick={() => ui.openFinancialGoal(d.goal!.id)} className="block w-full rounded-xl bg-surface p-3 text-left transition-colors hover:bg-line/50" aria-label={`${d.goal.title}: ${p.percent}% saved, ${app.fmtMoney(p.remainingMinor, cur)} remaining. Open details`}>
      <div className="flex items-center justify-between gap-2">
        <p className="truncate text-body font-semibold">{d.goal.title}</p>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden />
      </div>
      <div className="my-2">
        <ProgressBar value={p.percent} tone={p.reached ? "success" : "accent"} label={`${d.goal.title} progress`} />
      </div>
      <div className="flex items-baseline justify-between">
        <span className="text-label text-muted tabular">{p.percent}% · {app.fmtMoney(p.netMinor, cur)}</span>
        <span className="text-body font-semibold tabular">{p.reached ? "Reached 🎉" : `${app.fmtMoney(p.remainingMinor, cur)} to go`}</span>
      </div>
    </button>
  );
}

function ChainBlock({ app, d, large }: { app: AppView; d: Dashboard; large?: boolean }) {
  const ui = useUI();
  const m = STATUS_META[d.todayEval.status];
  const strip = evaluateRange(app.state, addDays(app.today, large ? -13 : -6), app.today, app.nowMs);
  return (
    <button onClick={() => ui.openChain()} className="block w-full rounded-xl bg-surface p-3 text-left transition-colors hover:bg-line/50" aria-label={`Consistency: ${d.stats.currentStreak} day streak, today ${m.label}. Open calendar`}>
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-body font-semibold">
          <Flame className="h-4 w-4 text-warning" aria-hidden />
          {d.stats.currentStreak}-day streak
        </span>
        <Badge tone={m.tone} icon={m.icon}>
          Today: {m.label}
        </Badge>
      </div>
      <div className="mt-2 grid gap-1" style={{ gridTemplateColumns: `repeat(${strip.length}, minmax(0, 1fr))` }} aria-hidden>
        {strip.map((e) => (
          <span key={e.date} className={cn("flex h-6 items-center justify-center rounded-md border", STATUS_META[e.status].cell)}>
            {STATUS_META[e.status].icon}
          </span>
        ))}
      </div>
    </button>
  );
}
