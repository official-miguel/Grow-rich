"use client";

import { useCallback, useSyncExternalStore } from "react";
import { WIDGET_DIMENSIONS, type WidgetPrefs } from "@/lib/store/store";

/** Widget position/size are per-device (a phone and a laptop shouldn't share coordinates). */
const KEY = "pf:v1:widget-prefs";
const DEFAULT: WidgetPrefs = { mode: "widget", size: "medium", x: null, y: null, w: WIDGET_DIMENSIONS.medium.w, h: WIDGET_DIMENSIONS.medium.h, collapsed: false };

let cache: WidgetPrefs = DEFAULT;
let loaded = false;
const listeners = new Set<() => void>();

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) cache = { ...DEFAULT, ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
}

export function setWidgetPrefs(patch: Partial<WidgetPrefs>) {
  load();
  cache = { ...cache, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    /* ignore */
  }
  listeners.forEach((l) => l());
}

export function hasStoredWidgetPrefs(): boolean {
  try {
    return localStorage.getItem(KEY) !== null;
  } catch {
    return false;
  }
}

export function useWidgetPrefs(): [WidgetPrefs, (p: Partial<WidgetPrefs>) => void] {
  const sub = useCallback((l: () => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, []);
  const prefs = useSyncExternalStore(
    sub,
    () => {
      load();
      return cache;
    },
    () => DEFAULT,
  );
  return [prefs, setWidgetPrefs];
}
