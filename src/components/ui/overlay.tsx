"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ChevronLeft, X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button, IconButton } from "./button";
import { cn } from "@/lib/cn";

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

function useFocusTrap(open: boolean, ref: React.RefObject<HTMLElement>, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current;
    const first = el?.querySelector<HTMLElement>("[data-autofocus]") ?? el?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? el)?.focus();
    const onKey = (e: KeyboardEvent) => {
      // With stacked dialogs only the topmost one reacts.
      const stack = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
      if (el && stack.length && stack[stack.length - 1] !== el) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      } else if (e.key === "Tab" && el) {
        const items = Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((n) => n.offsetParent !== null);
        if (!items.length) return;
        const a = items[0];
        const z = items[items.length - 1];
        if (e.shiftKey && document.activeElement === a) {
          e.preventDefault();
          z.focus();
        } else if (!e.shiftKey && document.activeElement === z) {
          e.preventDefault();
          a.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      prev?.focus?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
}

interface PanelProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg";
  /** Drawer slides from the right on desktop. Dialog is centred (bottom sheet on mobile). */
  variant?: "dialog" | "drawer";
  headerExtra?: ReactNode;
}

export function Overlay({ open, onClose, title, description, children, footer, size = "md", variant = "dialog", headerExtra }: PanelProps) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const reduce = useReducedMotion();
  useFocusTrap(open, ref, onClose);
  if (typeof document === "undefined") return null;

  const width = size === "sm" ? "sm:max-w-sm" : size === "lg" ? "sm:max-w-2xl" : "sm:max-w-lg";
  const dur = reduce ? 0 : 0.2;
  const drawer = variant === "drawer";

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[100]">
          <motion.div
            className="absolute inset-0"
            style={{ background: "rgb(var(--scrim))" }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: dur }}
            onClick={onClose}
            aria-hidden
          />
          <div className={cn("absolute inset-0 flex pointer-events-none", drawer ? "items-stretch justify-end" : "items-end justify-center sm:items-center sm:p-6")}>
            <motion.div
              ref={ref}
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
              tabIndex={-1}
              initial={drawer ? { x: 40, opacity: 0 } : { y: 24, opacity: 0, scale: 0.98 }}
              animate={drawer ? { x: 0, opacity: 1 } : { y: 0, opacity: 1, scale: 1 }}
              exit={drawer ? { x: 40, opacity: 0 } : { y: 16, opacity: 0, scale: 0.98 }}
              transition={{ duration: dur, ease: [0.2, 0.8, 0.2, 1] }}
              className={cn(
                "pointer-events-auto flex w-full flex-col bg-elevated shadow-float outline-none",
                drawer ? "h-full rounded-t-[28px] sm:max-w-md sm:rounded-l-2xl sm:rounded-tr-none" : cn("max-h-[92vh] rounded-t-[28px] sm:rounded-2xl", width),
              )}
            >
              {/* Phones: a sheet with a grab handle, a round back button on the left, the title centred and actions on the right. */}
              <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line sm:hidden" aria-hidden />
              <header className="grid grid-cols-[auto,1fr,auto] items-center gap-3 px-4 pb-2 pt-3 sm:flex sm:items-start sm:justify-between sm:px-6 sm:pb-3 sm:pt-6">
                <IconButton label="Back" className="h-10 w-10 bg-surface sm:hidden" onClick={onClose}>
                  <ChevronLeft className="h-5 w-5" />
                </IconButton>
                <div className="min-w-0 text-center sm:text-left">
                  <h2 id={titleId} className="truncate text-[17px] font-bold leading-6 tracking-tight sm:text-card">
                    {title}
                  </h2>
                  {description && <p className="mt-0.5 text-label text-muted sm:text-body">{description}</p>}
                </div>
                <div className="flex min-w-10 items-center justify-end gap-1">
                  {headerExtra}
                  <IconButton label="Close" className="hidden sm:inline-flex" onClick={onClose}>
                    <X className="h-5 w-5" />
                  </IconButton>
                </div>
              </header>
              <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-4 pb-4 sm:px-6">{children}</div>
              {footer && (
                <footer className="safe-bottom flex flex-wrap items-center justify-end gap-2 border-t border-line px-4 py-3 max-sm:[&>*]:min-w-[40%] max-sm:[&>*]:flex-1 max-sm:[&>*:last-child]:basis-full sm:px-6 sm:py-4">{footer}</footer>
              )}
            </motion.div>
          </div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = "Confirm",
  destructive,
  loading,
  children,
}: {
  children?: ReactNode;
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmLabel?: string;
  destructive?: boolean;
  loading?: boolean;
}) {
  return (
    <Overlay
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={destructive ? "danger" : "primary"} onClick={onConfirm} loading={loading} data-autofocus>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="text-body text-muted">{description}</p>
      {children}
    </Overlay>
  );
}
