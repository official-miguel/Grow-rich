"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

/** Wraps the browser's install prompt (Chrome/Edge/Android). iOS has no prompt: it needs Share → Add to Home Screen. */
interface InstallEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferred: InstallEvent | null = null;
let installed = false;
let listening = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

/** Call once at startup so an early `beforeinstallprompt` is not missed. */
export function listenForInstall() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as InstallEvent;
    emit();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    installed = true;
    emit();
  });
}

export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia?.("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
}

export function isIOS(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
}

export async function promptInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
  if (!deferred) return "unavailable";
  const e = deferred;
  deferred = null;
  emit();
  await e.prompt();
  const { outcome } = await e.userChoice;
  return outcome;
}

export function useInstall() {
  const canPrompt = useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => !!deferred,
    () => false,
  );
  const [env, setEnv] = useState({ standalone: false, ios: false });
  useEffect(() => setEnv({ standalone: isStandalone() || installed, ios: isIOS() }), [canPrompt]);
  return { canPrompt, ...env };
}
