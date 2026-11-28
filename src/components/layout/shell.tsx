"use client";

import { BarChart3, CalendarDays, ChevronsLeft, ChevronsRight, Flame, LayoutDashboard, Mic, Minimize2, MoreHorizontal, PanelBottomOpen, Plus, Settings, Target, Wallet, WifiOff, X, Zap } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Button, IconButton } from "@/components/ui/button";
import { usePersistError, store, useWorkspace } from "@/lib/store/store";
import { cn } from "@/lib/cn";
import { APP_NAME } from "./providers";
import { SyncBadge } from "./cloud";
import { useUI } from "./ui-context";

/** The brand lockup: Grand Hotel script wordmark with the Trillionaire Designs tag. */
export function Wordmark({ size = "lg" }: { size?: "md" | "lg" }) {
  return (
    <span className="inline-block leading-none">
      <span className={cn("wordmark block", size === "lg" ? "text-[28px]" : "text-[24px]")}>{APP_NAME}</span>
      <span className="mt-0.5 block font-mono text-[10px] font-semibold tracking-tight text-accent-ink">by Trillionaire Designs {"</>"}</span>
    </span>
  );
}

const WORKSPACE_NAV = [
  { href: "/overview", label: "Overview", icon: LayoutDashboard },
  { href: "/activities", label: "Activities", icon: CalendarDays },
  { href: "/financial-goals", label: "Financial Goals", icon: Wallet },
  { href: "/personal-goals", label: "Personal Goals", icon: Target },
  { href: "/chain", label: "My Chain", icon: Flame },
  { href: "/insights", label: "Insights", icon: BarChart3 },
];
const PREF_NAV = [{ href: "/settings", label: "Settings", icon: Settings }];
const MOBILE_PRIMARY = ["/overview", "/activities", "/financial-goals", "/chain"];

function useOnline() {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    setOnline(navigator.onLine);
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  return online;
}

export function Shell({ children, onCompact }: { children: ReactNode; onCompact: () => void }) {
  const path = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [more, setMore] = useState(false);
  const online = useOnline();
  const persistError = usePersistError();
  const workspace = useWorkspace();
  const { openQuickAdd } = useUI();

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem("pf:v1:sidebar") === "1");
    } catch {
      /* ignore */
    }
  }, []);
  useEffect(() => setMore(false), [path]);
  const toggle = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem("pf:v1:sidebar", c ? "0" : "1");
      } catch {
        /* ignore */
      }
      return !c;
    });

  const link = (n: (typeof WORKSPACE_NAV)[number], showLabel: boolean) => {
    const active = path === n.href || path.startsWith(n.href + "/");
    return (
      <Link
        key={n.href}
        href={n.href}
        aria-current={active ? "page" : undefined}
        title={showLabel ? undefined : n.label}
        className={cn("flex min-h-[40px] items-center gap-3 rounded-full px-3.5 text-body font-medium transition-colors", active ? "bg-accent font-semibold text-accent-fg" : "text-muted hover:bg-surface hover:text-fg", !showLabel && "justify-center px-0")}
      >
        <n.icon className="h-[18px] w-[18px] shrink-0" aria-hidden />
        {showLabel ? n.label : <span className="sr-only">{n.label}</span>}
      </Link>
    );
  };

  return (
    <div className="min-h-screen bg-bg">
      <aside className={cn("fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-line bg-bg md:flex", collapsed ? "w-[68px]" : "w-64")}>
        <div className={cn("flex h-20 items-center", collapsed ? "justify-center" : "justify-between pl-5 pr-3")}>
          {!collapsed && <Wordmark />}
          <IconButton label={collapsed ? "Expand sidebar" : "Collapse sidebar"} onClick={toggle}>
            {collapsed ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
          </IconButton>
        </div>
        <nav aria-label="Primary" className="flex-1 space-y-6 overflow-y-auto px-3 py-2">
          <div>
            {!collapsed && <p className="px-3 pb-1 text-label font-semibold uppercase tracking-widest text-muted">Workspace</p>}
            <div className="space-y-0.5">{WORKSPACE_NAV.map((n) => link(n, !collapsed))}</div>
          </div>
          <div>
            {!collapsed && <p className="px-3 pb-1 text-label font-semibold uppercase tracking-widest text-muted">Preferences</p>}
            <div className="space-y-0.5">{PREF_NAV.map((n) => link(n, !collapsed))}</div>
          </div>
        </nav>
        <div className="space-y-2 p-3">
          {!collapsed && <SyncBadge className="w-full" />}
          <Button variant="secondary" className={cn("w-full", collapsed && "px-0")} onClick={onCompact} icon={<Minimize2 className="h-4 w-4" />} title="Switch to the compact widget">
            {!collapsed && "Compact widget"}
            {collapsed && <span className="sr-only">Compact widget</span>}
          </Button>
        </div>
      </aside>

      <div className={cn("transition-[padding] duration-200", collapsed ? "md:pl-[68px]" : "md:pl-64")}>
        {workspace === "demo" && (
          <div className="flex items-center justify-center gap-3 bg-warning/15 px-4 py-2 text-center text-body text-warning" role="status">
            <span className="font-medium">Demo workspace — sample data only, not real records.</span>
            <button className="underline" onClick={() => store.switchWorkspace("real")}>
              Exit demo
            </button>
          </div>
        )}
        {persistError && (
          <div role="alert" className="bg-danger/10 px-4 py-2 text-center text-body text-danger">
            {persistError}
          </div>
        )}
        {!online && (
          <div className="flex items-center justify-center gap-2 bg-surface px-4 py-1.5 text-label text-muted" role="status">
            <WifiOff className="h-3.5 w-3.5" aria-hidden /> You&apos;re offline. Everything is stored on this device and keeps working.
          </div>
        )}
        <header className="sticky top-0 z-20 hidden h-16 items-center justify-between gap-4 border-b border-line bg-bg/85 px-8 backdrop-blur md:flex">
          {/* Overview and Activities carry their own quick-add bar, so the top bar offers one everywhere else. */}
          {path.startsWith("/overview") || path.startsWith("/activities") ? (
            <span />
          ) : (
            <button
              type="button"
              onClick={openQuickAdd}
              className="flex h-10 w-full max-w-md items-center gap-3 rounded-full border border-line bg-bg px-4 text-left text-body text-muted shadow-card transition-colors hover:border-fg/40"
            >
              <Zap className="h-4 w-4 shrink-0 text-accent-ink" aria-hidden />
              <span className="flex-1 truncate">Add anything: &ldquo;Gym 6pm every mon&rdquo;</span>
              <Mic className="h-4 w-4 shrink-0" aria-hidden />
              <kbd className="rounded-md border border-line bg-surface px-1.5 font-mono text-[11px] text-muted">N</kbd>
              <span className="sr-only">Open quick add, with voice entry</span>
            </button>
          )}
          <SyncBadge showSignIn={false} />
        </header>
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-line bg-bg/85 px-4 backdrop-blur md:hidden">
          <Wordmark size="md" />
          <div className="flex items-center gap-1">
            <SyncBadge showSignIn={false} />
            <IconButton label="Compact widget" onClick={onCompact}>
              <PanelBottomOpen className="h-5 w-5" />
            </IconButton>
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-6xl px-4 pb-28 pt-6 md:px-8 md:pb-12 md:pt-8">
          {children}
        </main>
      </div>

      <nav aria-label="Primary mobile" className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-line bg-bg/90 backdrop-blur md:hidden">
        <ul className="grid grid-cols-5">
          {WORKSPACE_NAV.filter((n) => MOBILE_PRIMARY.includes(n.href)).map((n) => {
            const active = path.startsWith(n.href);
            return (
              <li key={n.href}>
                <Link href={n.href} aria-current={active ? "page" : undefined} className={cn("relative flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium", active ? "font-semibold text-fg" : "text-muted")}>
                  {active && <span className="absolute top-0 h-[3px] w-8 rounded-b-full bg-accent" aria-hidden />}
                  <n.icon className="h-5 w-5" aria-hidden />
                  {n.label.replace("Financial Goals", "Money")}
                </Link>
              </li>
            );
          })}
          <li>
            <button onClick={() => setMore(true)} aria-label="More" className="flex min-h-[56px] w-full flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-muted">
              <MoreHorizontal className="h-5 w-5" aria-hidden />
              More
            </button>
          </li>
        </ul>
      </nav>
      {!more && (
        <button
          type="button"
          onClick={openQuickAdd}
          aria-label="Quick add, with voice"
          className="fixed right-4 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-accent text-accent-fg shadow-float transition-transform active:scale-95 md:hidden"
          style={{ bottom: "calc(4.5rem + env(safe-area-inset-bottom))" }}
        >
          <Plus className="h-7 w-7" strokeWidth={2.5} aria-hidden />
        </button>
      )}
      {more && (
        <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true" aria-label="More navigation">
          <button className="absolute inset-0 bg-black/40" aria-label="Close menu" onClick={() => setMore(false)} />
          <div className="safe-bottom absolute inset-x-0 bottom-0 rounded-t-2xl bg-elevated p-4 shadow-float">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-card">More</p>
              <IconButton label="Close" onClick={() => setMore(false)}>
                <X className="h-5 w-5" />
              </IconButton>
            </div>
            <div className="space-y-1">{[...WORKSPACE_NAV.filter((n) => !MOBILE_PRIMARY.includes(n.href)), ...PREF_NAV].map((n) => link(n, true))}</div>
          </div>
        </div>
      )}
    </div>
  );
}
