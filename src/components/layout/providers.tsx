"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ToastProvider, useToast } from "@/components/ui/toast";
import { UIProvider } from "./ui-context";
import { store, useAppState, useNowMs } from "@/lib/store/store";
import { dueReminders, showBrowserNotification } from "@/lib/services/notification-service";
import { formatTime } from "@/lib/dates";
import { PageSkeleton } from "@/components/ui/misc";
import { CloudBridge, ImportPrompt } from "./cloud";
import { listenForInstall } from "@/hooks/use-install";

export const APP_NAME = "Grow Rich"; // Change the name here (plus layout.tsx metadata and public/manifest.webmanifest).

function ThemeApplier() {
  const state = useAppState();
  const theme = state?.profile.theme ?? "system";
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = theme === "dark" || (theme === "system" && mq.matches);
      document.documentElement.dataset.theme = dark ? "dark" : "light";
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [theme]);
  return null;
}

/** Fires in-app toasts (and system notifications if permitted) for due reminders. */
function ReminderRunner() {
  const state = useAppState();
  const now = useNowMs();
  const toast = useToast();
  const busy = useRef(false);
  useEffect(() => {
    if (!state || !now || busy.current) return;
    const due = dueReminders(state, now);
    if (!due.length) return;
    busy.current = true;
    for (const d of due.slice(0, 3)) {
      const o = d.occurrence;
      const when = formatTime(o.startTime, state.profile.timeFormat);
      const msg = o.reminderMinutes ? `${o.title} starts at ${when}` : `${o.title} is starting now`;
      toast.show(msg, { kind: "info", duration: 8000 });
      if (state.profile.reminders.browser) showBrowserNotification("Reminder", msg);
    }
    store.markReminders(due.map((d) => d.key));
    busy.current = false;
  }, [state, now, toast]);
  return null;
}

function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
  }, []);
  return null;
}

export function Providers({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    listenForInstall();
    store.init();
    setReady(true);
  }, []);
  return (
    <ToastProvider>
      <UIProvider>
        <ThemeApplier />
        <ServiceWorker />
        {ready ? (
          <>
            <ReminderRunner />
            <CloudBridge />
            <ImportPrompt />
            {children}
          </>
        ) : (
          <PageSkeleton />
        )}
      </UIProvider>
    </ToastProvider>
  );
}
