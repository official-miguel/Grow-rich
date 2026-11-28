"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FloatingWidget } from "@/components/widget/widget";
import { PopOutPortal } from "@/components/widget/popout-portal";
import { useApp } from "@/hooks/use-app";
import { hasStoredWidgetPrefs, setWidgetPrefs, useWidgetPrefs } from "@/hooks/use-widget-prefs";
import { greetingFor, formatLongDate } from "@/lib/dates";
import { WIDGET_DIMENSIONS } from "@/lib/store/store";
import { GlobalOverlays } from "./global-overlays";
import { Shell } from "./shell";
import { APP_NAME } from "./providers";

/**
 * Two experiences over the same data and services:
 *  - widget: calm canvas + floating compact dashboard
 *  - workspace: full-screen app with sidebar
 */
export function AppFrame({ children }: { children: ReactNode }) {
  const app = useApp();
  const [prefs] = useWidgetPrefs();
  const router = useRouter();
  const path = usePathname();
  const reduce = useReducedMotion();
  const [init, setInit] = useState(false);

  // First visit: honour the profile's "start in widget" preference.
  useEffect(() => {
    if (!app || init) return;
    setInit(true);
    if (!hasStoredWidgetPrefs()) {
      const size = app.state.profile.defaultWidgetSize;
      setWidgetPrefs({ mode: app.state.profile.startInWidgetMode ? "widget" : "workspace", size, w: WIDGET_DIMENSIONS[size].w, h: WIDGET_DIMENSIONS[size].h });
    }
  }, [app, init]);

  // Wait for first-visit defaults so we never flash the wrong experience.
  if (!app || (!init && !hasStoredWidgetPrefs())) return null;
  const widgetMode = prefs.mode === "widget";

  const expand = () => {
    setWidgetPrefs({ mode: "workspace" });
    if (path === "/" || path === "/login") router.push("/overview");
  };

  return (
    <>
      <AnimatePresence mode="wait" initial={false}>
        {widgetMode ? (
          <motion.main
            key="canvas"
            initial={reduce ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="flex min-h-screen flex-col items-center justify-center bg-surface px-6 text-center"
          >
            <p className="text-label font-semibold uppercase tracking-widest text-muted">{APP_NAME}</p>
            <h1 className="mt-2 text-title">
              {greetingFor(app.hour)}
              {app.state.profile.displayName ? `, ${app.state.profile.displayName.split(" ")[0]}` : ""}
            </h1>
            <p className="mt-1 text-body text-muted">{formatLongDate(app.today)}</p>
            <p className="mt-6 max-w-sm text-body text-muted">Know what matters. Do what matters. Measure your progress.</p>
            <Button className="mt-6" variant="secondary" icon={<Sparkles className="h-4 w-4" />} onClick={expand}>
              Open full workspace
            </Button>
          </motion.main>
        ) : (
          <motion.div
            key="workspace"
            initial={reduce ? false : { opacity: 0, scale: 0.985 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
          >
            <Shell onCompact={() => setWidgetPrefs({ mode: "widget" })}>{children}</Shell>
          </motion.div>
        )}
      </AnimatePresence>
      {(widgetMode || app.state.profile.showWidgetInWorkspace) && <FloatingWidget onExpand={widgetMode ? expand : () => setWidgetPrefs({ mode: "workspace" })} />}
      <PopOutPortal />
      <GlobalOverlays />
    </>
  );
}

