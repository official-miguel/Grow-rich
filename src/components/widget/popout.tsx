"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

/**
 * Pop-out widget: the same widget body rendered into a Document Picture-in-Picture window, which desktop
 * Chrome/Edge keep on top of other windows (so it floats over your laptop screen, outside the browser).
 * Everything stays one React tree, so it reads the same store and runs the same services as the in-page widget.
 * Not available on phones/tablets or in Safari/Firefox: callers must check canPopOut().
 */
interface DocumentPiP {
  requestWindow(opts?: { width?: number; height?: number }): Promise<Window>;
}
const api = (): DocumentPiP | undefined => (typeof window === "undefined" ? undefined : (window as unknown as { documentPictureInPicture?: DocumentPiP }).documentPictureInPicture);

export const canPopOut = () => !!api();

let win: Window | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f));

function copyStyles(target: Window) {
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      const css = Array.from(sheet.cssRules).map((r) => r.cssText).join("\n");
      const el = target.document.createElement("style");
      el.textContent = css;
      target.document.head.appendChild(el);
    } catch {
      if (sheet.href) {
        const l = target.document.createElement("link");
        l.rel = "stylesheet";
        l.href = sheet.href;
        target.document.head.appendChild(l);
      }
    }
  }
}

function mirrorTheme(target: Window) {
  const apply = () => (target.document.documentElement.dataset.theme = document.documentElement.dataset.theme ?? "light");
  apply();
  const mo = new MutationObserver(apply);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => mo.disconnect();
}

export async function openPopOut(): Promise<"opened" | "already" | "unsupported" | "blocked"> {
  const dpip = api();
  if (!dpip) return "unsupported";
  if (win && !win.closed) return "already";
  try {
    const w = await dpip.requestWindow({ width: 380, height: 520 });
    copyStyles(w);
    const stopTheme = mirrorTheme(w);
    w.document.title = "Grow Rich";
    w.addEventListener("pagehide", () => {
      stopTheme();
      win = null;
      emit();
    });
    win = w;
    emit();
    return "opened";
  } catch {
    return "blocked";
  }
}

export function closePopOut() {
  win?.close();
  win = null;
  emit();
}

export function usePopOutOpen(): boolean {
  return useSyncExternalStore(subscribe, () => !!win && !win.closed, () => false);
}

function useCanPopOut() {
  const [can, setCan] = useState(false);
  useEffect(() => setCan(canPopOut()), []);
  return can;
}
export { useCanPopOut };
export const getPopOutWindow = () => win;


