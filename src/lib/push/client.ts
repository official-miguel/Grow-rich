"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { isIOS, isStandalone } from "@/hooks/use-install";

/**
 * Browser side of Firebase Cloud Messaging. Uses only PUBLIC Firebase web config (it is meant to be in the browser).
 * The firebase SDK is loaded on demand so it never weighs on the first page load.
 */
const TOKEN_KEY = "pf:v1:push-token";

export function firebaseConfig() {
  const c = {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  };
  const vapidKey = process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY;
  return c.apiKey && c.projectId && c.messagingSenderId && c.appId && vapidKey ? { config: c as Required<typeof c>, vapidKey } : null;
}

export const isPushConfigured = () => firebaseConfig() !== null;

export type PushSupport = "ok" | "unsupported" | "needs-install";
/** iPhone/iPad only deliver web push to an installed (home-screen) app. */
export function pushSupport(): PushSupport {
  if (typeof window === "undefined" || !("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) return isIOS() && !isStandalone() ? "needs-install" : "unsupported";
  return "ok";
}

export function savedPushToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}
const saveToken = (t: string | null) => {
  try {
    if (t) localStorage.setItem(TOKEN_KEY, t);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignore */
  }
};

export function pushEnabledHere(): boolean {
  return typeof Notification !== "undefined" && Notification.permission === "granted" && !!savedPushToken();
}

export type EnableResult = { ok: true } | { ok: false; reason: "not-configured" | "unsupported" | "needs-install" | "denied" | "dismissed" | "no-service-worker" | "failed"; detail?: string };

export async function enablePush(sb: SupabaseClient): Promise<EnableResult> {
  const fb = firebaseConfig();
  if (!fb) return { ok: false, reason: "not-configured" };
  const support = pushSupport();
  if (support !== "ok") return { ok: false, reason: support };
  try {
    const perm = await Notification.requestPermission();
    if (perm !== "granted") return { ok: false, reason: perm === "denied" ? "denied" : "dismissed" };
    // Push is delivered through the app's own service worker (public/sw.js), which is only registered in production builds.
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return { ok: false, reason: "no-service-worker" };
    await navigator.serviceWorker.ready;
    const [{ getApps, initializeApp }, { getMessaging, getToken, isSupported }] = await Promise.all([import("firebase/app"), import("firebase/messaging")]);
    if (!(await isSupported())) return { ok: false, reason: "unsupported" };
    const app = getApps()[0] ?? initializeApp(fb.config);
    const token = await getToken(getMessaging(app), { vapidKey: fb.vapidKey, serviceWorkerRegistration: reg });
    if (!token) return { ok: false, reason: "failed", detail: "Firebase returned no token" };
    const { error } = await sb.rpc("register_push_token", { p_token: token, p_user_agent: navigator.userAgent });
    if (error) return { ok: false, reason: "failed", detail: error.message };
    saveToken(token);
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: "failed", detail: (e as Error).message };
  }
}

/** Stop pushes to this device (best effort: always clears the local flag). Call before signing out. */
export async function disablePush(sb: SupabaseClient | null): Promise<void> {
  const token = savedPushToken();
  saveToken(null);
  if (!token) return;
  try {
    await sb?.from("push_tokens").delete().eq("token", token);
  } catch {
    /* the server also drops tokens that Firebase reports as invalid */
  }
  try {
    const fb = firebaseConfig();
    if (!fb) return;
    const [{ getApps }, { getMessaging, deleteToken }] = await Promise.all([import("firebase/app"), import("firebase/messaging")]);
    const app = getApps()[0];
    if (app) await deleteToken(getMessaging(app));
  } catch {
    /* ignore */
  }
}
