"use client";

import { BarChart3, CalendarDays, ChevronsLeft, ChevronsRight, Flame, LayoutDashboard, Minimize2, MoreHorizontal, PanelBottomOpen, Settings, Target, Wallet, WifiOff, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Button, IconButton } from "@/components/ui/button";
import { usePersistError, store, useWorkspace } from "@/lib/store/store";
import { cn } from "@/lib/cn";
import { APP_NAME } from "./providers";
import { SyncBadge } from "./cloud";
import { useUI } from "./ui-context";
import { Plus } from "lucide-react";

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
  const { openActivityForm } = useUI();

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
        className={cn("flex min-h-[40px] items-center gap-3 rounded-xl px-3 text-body font-medium transition-colors", active ? "bg-accent/10 text-accent" : "text-muted hover:bg-surface hover:text-fg", !showLabel && "justify-center px-0")}
      >
        <n.icon className="h-[18px] w-[18px] shrink-0" aria-hidden />
        {showLabel ? n.label : <span className="sr-only">{n.label}</span>}
      </Link>
    );
  };

  return (
    <div className="min-h-screen bg-bg">
      <aside className={cn("fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-line bg-surface/60 backdrop-blur md:flex", collapsed ? "w-[68px]" : "w-60")}>
        <div className={cn("flex h-16 items-center", collapsed ? "justify-center" : "justify-between px-4")}>
          {!collapsed && <span className="text-card">{APP_NAME}</span>}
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

      <div className={cn("transition-[padding] duration-200", collapsed ? "md:pl-[68px]" : "md:pl-60")}>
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
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-line bg-bg/85 px-4 backdrop-blur md:hidden">
          <span className="text-card">{APP_NAME}</span>
          <div className="flex items-center gap-1">
            <SyncBadge showSignIn={false} />
            <IconButton label="Add activity" onClick={() => openActivityForm({ mode: "create" })}>
              <Plus className="h-5 w-5" />
            </IconButton>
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
                <Link href={n.href} aria-current={active ? "page" : undefined} className={cn("flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium", active ? "text-accent" : "text-muted")}>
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
