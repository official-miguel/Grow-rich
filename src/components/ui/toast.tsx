"use client";

import { AnimatePresence, motion } from "framer-motion";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

type ToastKind = "success" | "error" | "info";
interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
  action?: { label: string; onClick: () => void };
}

interface ToastApi {
  show: (message: string, opts?: { kind?: ToastKind; action?: ToastItem["action"]; duration?: number }) => void;
  success: (m: string, action?: ToastItem["action"]) => void;
  error: (m: string) => void;
}

const Ctx = createContext<ToastApi | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);
  const dismiss = useCallback((id: number) => setItems((l) => l.filter((t) => t.id !== id)), []);
  const show = useCallback<ToastApi["show"]>(
    (message, opts = {}) => {
      const id = ++seq.current;
      setItems((l) => [...l.slice(-3), { id, kind: opts.kind ?? "info", message, action: opts.action }]);
      setTimeout(() => dismiss(id), opts.duration ?? (opts.action ? 7000 : 4000));
    },
    [dismiss],
  );
  const api = useMemo<ToastApi>(
    () => ({
      show,
      success: (m, action) => show(m, { kind: "success", action }),
      error: (m) => show(m, { kind: "error", duration: 6000 }),
    }),
    [show],
  );
  const Icon = { success: CheckCircle2, error: AlertCircle, info: Info };
  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-[200] flex flex-col items-center gap-2 px-4 md:bottom-4" role="region" aria-label="Notifications" aria-live="polite">
        <AnimatePresence>
          {items.map((t) => {
            const I = Icon[t.kind];
            return (
              <motion.div
                key={t.id}
                layout
                initial={{ opacity: 0, y: 12, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, scale: 0.97 }}
                transition={{ duration: 0.18 }}
                role={t.kind === "error" ? "alert" : "status"}
                className="pointer-events-auto flex max-w-md items-center gap-3 rounded-xl border border-line bg-elevated px-4 py-3 shadow-float"
              >
                <I className={cn("h-5 w-5 shrink-0", t.kind === "success" && "text-success", t.kind === "error" && "text-danger", t.kind === "info" && "text-accent-ink")} aria-hidden />
                <span className="text-body">{t.message}</span>
                {t.action && (
                  <button
                    className="shrink-0 rounded-md px-2 py-1 text-body font-semibold text-accent-ink hover:bg-accent/10"
                    onClick={() => {
                      t.action!.onClick();
                      dismiss(t.id);
                    }}
                  >
                    {t.action.label}
                  </button>
                )}
                <button aria-label="Dismiss" onClick={() => dismiss(t.id)} className="shrink-0 text-muted hover:text-fg">
                  <X className="h-4 w-4" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </Ctx.Provider>
  );
}

export function useToast(): ToastApi {
  const v = useContext(Ctx);
  if (!v) throw new Error("useToast must be used inside ToastProvider");
  return v;
}
