"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useApp } from "@/hooks/use-app";
import { getPopOutWindow, usePopOutOpen } from "./popout";
import { tierOf, WidgetBody } from "./widget";

/** Mount once (in AppFrame). Renders into the pop-out window while one is open. */
export function PopOutPortal() {
  const app = useApp();
  const open = usePopOutOpen();
  const [h, setH] = useState(520);
  useEffect(() => {
    if (!getPopOutWindow()) return;
    const w = getPopOutWindow()!;
    const on = () => setH(w.innerHeight);
    on();
    w.addEventListener("resize", on);
    return () => w.removeEventListener("resize", on);
  }, [open]);
  if (!open || !getPopOutWindow() || !app) return null;
  return createPortal(
    <div className="min-h-screen bg-elevated p-3 text-fg">
      <WidgetBody app={app} tier={tierOf(h)} />
      <p className="mt-3 text-center text-label text-muted">Details and forms open in the main Grow Rich window.</p>
    </div>,
    getPopOutWindow()!.document.body,
  );
}
