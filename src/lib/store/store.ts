"use client";

import { useSyncExternalStore } from "react";
import type { AppState, WidgetSize } from "@/types";
import { emptyState, systemCtx, type Ctx, type Result } from "@/lib/services/common";
import { ensureHorizon } from "@/lib/services/activity-service";
import { settleSnapshots } from "@/lib/services/consistency-service";
import { buildDemoState } from "@/lib/services/demo";
import { markFired } from "@/lib/services/notification-service";
import { SyncEngine, type SyncStatus } from "@/lib/sync/engine";
import { SupabaseRemote } from "@/lib/sync/remote";
import { getSupabase } from "@/lib/supabase/client";

/**
 * Local-first persistence boundary.
 *
 * All domain logic lives in pure services (lib/services). This store only
 *  1. holds the current AppState,
 *  2. runs a service against it, and
 *  3. persists the result to this device (always), and
 *  4. when signed in, hands the same state to the SyncEngine, which merges it with Supabase.
 *
 * The device copy is the working copy, so the app stays instant and fully usable offline; the cloud is
 * reconciled in the background (src/lib/sync).
 */

const PREFIX = "pf:v1:";
const WORKSPACE_KEY = PREFIX + "workspace";
const ACTIVE_USER_KEY = PREFIX + "active-user";

export interface CloudUser {
  id: string;
  email: string;
}

export type WorkspaceKind = "real" | "demo";

export interface WidgetPrefs {
  mode: "widget" | "workspace";
  size: WidgetSize;
  x: number | null;
  y: number | null;
  w: number;
  h: number;
  collapsed: boolean;
}

export const WIDGET_DIMENSIONS: Record<WidgetSize, { w: number; h: number }> = {
  small: { w: 340, h: 250 },
  medium: { w: 380, h: 470 },
  large: { w: 460, h: 690 },
};

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function safeSet(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

class AppStore {
  private state: AppState | null = null;
  private listeners = new Set<() => void>();
  private nowMs = 0;
  private workspace: WorkspaceKind = "real";
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private ticker: ReturnType<typeof setInterval> | null = null;
  persistError: string | null = null;
  private userKey = "local";
  cloud: SyncEngine | null = null;
  cloudUser: CloudUser | null = null;
  /** Local-mode data found at first sign-in, waiting for the user to decide whether to upload it. */
  importOffer: AppState | null = null;
  private pendingUser: CloudUser | null = null;
  private tickCount = 0;

  // -------- subscription
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  private emit() {
    this.listeners.forEach((l) => l());
  }
  getState = () => this.state;
  getNow = () => this.nowMs;
  getWorkspace = () => this.workspace;

  private key(kind: WorkspaceKind) {
    return `${PREFIX}${this.userKey}:${kind}`;
  }

  // -------- lifecycle
  init(userKey?: string) {
    if (this.state) return;
    // Resume the last signed-in account's device copy immediately; the auth bridge confirms the session afterwards.
    this.userKey = userKey ?? (getSupabase() ? safeGet(ACTIVE_USER_KEY) : null) ?? "local";
    this.workspace = safeGet(WORKSPACE_KEY) === "demo" ? "demo" : "real";
    this.nowMs = Date.now();
    this.state = this.load(this.workspace);
    if (this.workspace === "demo" && this.isBlank(this.state)) this.state = this.seedDemo();
    this.state = this.normalize(this.state);
    this.start();
  }

  private start() {
    if (typeof window === "undefined") return;
    this.ticker = setInterval(() => this.tick(), 30_000);
    window.addEventListener("pagehide", () => this.flush());
    window.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        this.tick();
        this.syncNow();
      } else this.flush();
    });
    window.addEventListener("online", () => this.syncNow());
    window.addEventListener("storage", (e) => {
      if (e.key === this.key(this.workspace)) {
        this.state = this.normalize(this.load(this.workspace));
        this.emit();
      }
    });
  }

  private load(kind: WorkspaceKind): AppState {
    const raw = safeGet(this.key(kind));
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as AppState;
        if (parsed && parsed.schemaVersion === 1 && Array.isArray(parsed.series)) {
          return { ...emptyState(), ...parsed, profile: { ...emptyState().profile, ...parsed.profile } };
        }
      } catch {
        // Corrupt data: keep a copy for recovery instead of silently discarding it.
        safeSet(this.key(kind) + ":corrupt:" + Date.now(), raw);
      }
    }
    return emptyState({}, kind === "demo");
  }

  private ctx(): Ctx {
    return { ...systemCtx(), nowMs: this.nowMs };
  }

  /** Keep derived data current: materialise upcoming occurrences, record final-day snapshots. */
  private normalize(s: AppState): AppState {
    const ctx = this.ctx();
    let next = ensureHorizon(s, ctx);
    next = settleSnapshots(next, ctx);
    return next;
  }

  tick() {
    if (!this.state) return;
    this.nowMs = Date.now();
    const next = this.normalize(this.state);
    if (next !== this.state) {
      this.state = next;
      this.schedulePersist();
    }
    this.emit();
    // Pull other devices' changes roughly once a minute while the app is open.
    if (++this.tickCount % 2 === 0) this.syncNow();
  }

  /** Extend generated occurrences when the user browses far ahead (bounded by the service). */
  ensureThrough(date: string) {
    if (!this.state) return;
    const next = ensureHorizon(this.state, this.ctx(), date);
    if (next !== this.state) {
      this.state = next;
      this.schedulePersist();
      this.emit();
    }
  }

  // -------- mutation
  run<T>(fn: (s: AppState, ctx: Ctx) => Result<T>): Result<T> {
    if (!this.state) return { ok: false, error: { code: "INVALID_STATE", message: "The app is still loading." } };
    this.nowMs = Date.now();
    const ctx = this.ctx();
    const res = fn(this.state, ctx);
    if (res.ok && res.state !== this.state) {
      this.state = this.normalize(res.state);
      this.schedulePersist();
      this.emit();
      return { ...res, state: this.state };
    }
    return res;
  }

  /** For non-Result updates (profile, fired reminders). */
  update(fn: (s: AppState) => AppState) {
    if (!this.state) return;
    const next = fn(this.state);
    if (next !== this.state) {
      this.state = next;
      this.schedulePersist();
      this.emit();
    }
  }

  markReminders(keys: string[]) {
    this.update((s) => markFired(s, keys));
  }

  // -------- persistence
  private schedulePersist() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush(), 120);
    if (this.workspace === "real") this.cloud?.requestSync();
  }

  // -------- cloud
  /** True while the app is showing a signed-in account's device copy (even before the session is confirmed). */
  get onAccountCopy() {
    return this.userKey !== "local";
  }

  syncNow() {
    if (this.cloud && this.workspace === "real") void this.cloud.sync();
  }

  private userKeyOf(id: string) {
    return `${PREFIX}${id}:`;
  }

  /** The real-workspace state saved on this device for an account key (or null if none). */
  private peekReal(userKey: string): AppState | null {
    const raw = safeGet(`${PREFIX}${userKey}:real`);
    if (!raw) return null;
    try {
      const p = JSON.parse(raw) as AppState;
      return p && p.schemaVersion === 1 && Array.isArray(p.series) ? { ...emptyState(), ...p, profile: { ...emptyState().profile, ...p.profile } } : null;
    } catch {
      return null;
    }
  }

  /**
   * A confirmed Supabase session exists. Switch to that account's device copy and start syncing. If this browser
   * holds Local Mode data and the account has none here yet, ask before uploading it (see importOffer).
   */
  attachCloud(user: CloudUser) {
    if (!this.state || !getSupabase()) return;
    if (this.cloudUser?.id === user.id && (this.cloud || this.importOffer)) return;
    this.cloud?.stop();
    this.cloud = null;
    this.flush();
    if (this.userKey !== user.id) {
      const localReal = this.userKey === "local" ? (this.workspace === "real" ? this.state : this.peekReal("local")) : null;
      const hasDeviceCopy = safeGet(`${PREFIX}${user.id}:real`) !== null;
      this.userKey = user.id;
      safeSet(ACTIVE_USER_KEY, user.id);
      this.workspace = "real";
      safeSet(WORKSPACE_KEY, "real");
      this.nowMs = Date.now();
      this.state = this.normalize(this.load("real"));
      if (!hasDeviceCopy && localReal && !this.isBlank(localReal)) {
        this.cloudUser = user;
        this.importOffer = localReal;
        this.emit();
        return; // the first sync waits for the user's decision, so uploaded and downloaded data are merged, never overwritten
      }
    }
    this.startCloud(user);
  }

  /** The user's answer to the import question. */
  resolveImport(upload: boolean) {
    const offer = this.importOffer;
    const user = this.cloudUser;
    this.importOffer = null;
    if (!user) return;
    if (upload && offer && this.state) {
      this.state = this.normalize({ ...offer, isDemo: false });
      this.flush();
    }
    this.startCloud(user);
  }

  private startCloud(user: CloudUser) {
    const sb = getSupabase();
    if (!sb || !this.state) return;
    this.cloudUser = user;
    const metaKey = `${PREFIX}${user.id}:sync`;
    this.cloud = new SyncEngine({
      userId: user.id,
      remote: new SupabaseRemote(sb, user.id),
      getState: () => this.state!,
      applyState: (s) => this.applyRemote(s),
      isActive: () => this.workspace === "real" && this.userKey === user.id,
      storage: {
        load: () => {
          try {
            const raw = safeGet(metaKey);
            return raw ? JSON.parse(raw) : null;
          } catch {
            return null;
          }
        },
        save: (m) => void safeSet(metaKey, JSON.stringify(m)),
      },
    });
    this.cloud.subscribe(() => this.emit());
    if (!this.state.profile.email && user.email) this.update((s) => ({ ...s, profile: { ...s.profile, email: user.email } }));
    void this.cloud.sync();
    this.emit();
  }

  private applyRemote(s: AppState) {
    this.nowMs = Date.now();
    this.state = this.normalize(s);
    this.flush();
    this.emit();
  }

  /**
   * Leave the account and return to Local Mode. With `signOut` the unsynced changes are pushed first (returns the
   * number that could not be) and this device's copy of the account is removed so the next person on a shared
   * browser sees nothing. Without it (session expired elsewhere) the copy is kept so signing back in resumes it.
   */
  async detachCloud(opts: { signOut: boolean }): Promise<{ ok: boolean; pending: number }> {
    if (opts.signOut && this.cloud) {
      await this.cloud.sync();
      const pending = this.cloud.getStatus().pending;
      if (pending > 0) return { ok: false, pending };
    }
    const prefix = this.cloudUser ? this.userKeyOf(this.cloudUser.id) : null;
    this.flush();
    this.cloud?.stop();
    this.cloud = null;
    this.cloudUser = null;
    this.importOffer = null;
    if (opts.signOut && prefix) {
      try {
        for (const k of Object.keys(localStorage)) if (k.startsWith(prefix)) localStorage.removeItem(k);
      } catch {
        /* ignore */
      }
    }
    try {
      localStorage.removeItem(ACTIVE_USER_KEY);
    } catch {
      /* ignore */
    }
    this.userKey = "local";
    this.workspace = safeGet(WORKSPACE_KEY) === "demo" ? "demo" : "real";
    this.nowMs = Date.now();
    this.state = this.normalize(this.load(this.workspace));
    this.emit();
    return { ok: true, pending: 0 };
  }

  /** Deletes the account's data in the cloud (if signed in) and then everything on this device. */
  async eraseEverything() {
    if (this.cloud) await this.cloud.wipeRemote();
    this.eraseAll();
  }

  flush() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (!this.state) return;
    const ok = safeSet(this.key(this.workspace), JSON.stringify(this.state));
    const msg = ok ? null : "Couldn't save to this browser (storage full or blocked). Export your data to keep a copy.";
    if (msg !== this.persistError) {
      this.persistError = msg;
      this.emit();
    }
  }

  // -------- workspaces
  switchWorkspace(kind: WorkspaceKind) {
    this.flush();
    this.workspace = kind;
    safeSet(WORKSPACE_KEY, kind);
    this.nowMs = Date.now();
    let s = this.load(kind);
    if (kind === "demo" && this.isBlank(s)) s = this.seedDemo();
    this.state = this.normalize(s);
    this.flush();
    this.emit();
  }

  private isBlank(s: AppState) {
    return s.series.length === 0 && s.goals.length === 0;
  }

  private seedDemo(): AppState {
    const real = this.workspaceProfile();
    const s = buildDemoState({ timezone: real.timezone, currency: real.currency }, this.ctx());
    return { ...s, profile: { ...s.profile, theme: real.theme, timeFormat: real.timeFormat, dateFormat: real.dateFormat, weekStart: real.weekStart } };
  }

  private workspaceProfile() {
    const raw = safeGet(this.key("real"));
    try {
      if (raw) return { ...emptyState().profile, ...(JSON.parse(raw) as AppState).profile };
    } catch {
      /* fall through */
    }
    return emptyState().profile;
  }

  resetDemo() {
    // Do not flush first: that would write the old demo state back before we replace it.
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.workspace = "demo";
    safeSet(WORKSPACE_KEY, "demo");
    this.nowMs = Date.now();
    this.state = this.normalize(this.seedDemo());
    this.flush();
    this.emit();
  }

  /** Permanently deletes everything stored on this device for this account (real + demo). */
  eraseAll() {
    try {
      for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX)) localStorage.removeItem(k);
    } catch {
      /* ignore */
    }
    if (this.cloudUser) safeSet(ACTIVE_USER_KEY, this.cloudUser.id);
    this.workspace = "real";
    this.state = emptyState();
    this.nowMs = Date.now();
    this.emit();
  }

  replaceReal(s: AppState) {
    this.workspace = "real";
    safeSet(WORKSPACE_KEY, "real");
    this.state = this.normalize(s);
    this.flush();
    this.emit();
  }
}

export const store = new AppStore();

export function useAppState(): AppState | null {
  return useSyncExternalStore(store.subscribe, store.getState, () => null);
}
export function useNowMs(): number {
  return useSyncExternalStore(store.subscribe, store.getNow, () => 0);
}
export function useWorkspace(): WorkspaceKind {
  return useSyncExternalStore(store.subscribe, store.getWorkspace, () => "real" as WorkspaceKind);
}
export function usePersistError(): string | null {
  return useSyncExternalStore(store.subscribe, () => store.persistError, () => null);
}
export function useSyncStatus(): SyncStatus | null {
  return useSyncExternalStore(store.subscribe, () => store.cloud?.getStatus() ?? null, () => null);
}
export function useCloudUser(): CloudUser | null {
  return useSyncExternalStore(store.subscribe, () => store.cloudUser, () => null);
}
export function useImportOffer(): AppState | null {
  return useSyncExternalStore(store.subscribe, () => store.importOffer, () => null);
}
