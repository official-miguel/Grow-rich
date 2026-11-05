import type { AppState } from "@/types";
import { emptyBase, merge, pendingCount, planPush, type Base } from "./merge";
import type { Remote } from "./remote";
import { hashRow, keyOf, rowsToState, stateToRows, TABLES, type RowSet } from "./rows";

export type SyncPhase = "idle" | "syncing" | "offline" | "error";
export interface SyncStatus {
  phase: SyncPhase;
  /** Rows (changed or deleted) the server does not have yet. */
  pending: number;
  lastSyncedAt: number | null;
  error: string | null;
}

interface Meta {
  v: 1;
  /** Hash of every row as the server last had it. This IS the offline queue: pending work = rows that differ from it. */
  base: Base;
  initialized: boolean;
  lastSyncedAt: number | null;
}

export interface MetaStorage {
  load(): Meta | null;
  save(m: Meta): void;
}

export interface EngineDeps {
  userId: string;
  remote: Remote;
  getState(): AppState;
  /** Replaces the app state with the merged one. */
  applyState(s: AppState): void;
  storage: MetaStorage;
  /** Test hook. */
  now?: () => number;
  isOnline?: () => boolean;
  /** False while the app is showing something that must never reach the server (the demo workspace). */
  isActive?: () => boolean;
}

const isNetworkError = (e: unknown) => {
  const msg = String((e as { message?: string })?.message ?? e).toLowerCase();
  return e instanceof TypeError || msg.includes("failed to fetch") || msg.includes("networkerror") || msg.includes("network request failed") || msg.includes("load failed");
};

export function describeError(e: unknown): string {
  const x = e as { message?: string; details?: string; hint?: string; code?: string };
  const base = x?.message ?? String(e);
  return x?.code ? `${base} (${x.code})` : base;
}

export class SyncEngine {
  private meta: Meta;
  private inflight: Promise<void> | null = null;
  private again = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private failures = 0;
  private stopped = false;
  private listeners = new Set<() => void>();
  status: SyncStatus = { phase: "idle", pending: 0, lastSyncedAt: null, error: null };

  constructor(private d: EngineDeps) {
    this.meta = d.storage.load() ?? { v: 1, base: emptyBase(), initialized: false, lastSyncedAt: null };
    for (const t of TABLES) this.meta.base[t] ??= {};
    this.status.lastSyncedAt = this.meta.lastSyncedAt;
    this.status.pending = this.computePending();
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  getStatus = () => this.status;
  private set(patch: Partial<SyncStatus>) {
    this.status = { ...this.status, ...patch };
    this.listeners.forEach((l) => l());
  }

  private online() {
    return this.d.isOnline ? this.d.isOnline() : typeof navigator === "undefined" || navigator.onLine !== false;
  }
  private computePending() {
    return pendingCount(stateToRows(this.d.getState(), this.d.userId), this.meta.base);
  }

  /** Called after every local change: refresh the pending count and sync shortly after (debounced). */
  requestSync(delayMs = 1500) {
    if (this.stopped) return;
    this.set({ pending: this.computePending() });
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.sync(), delayMs);
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    if (this.retry) clearTimeout(this.retry);
  }

  /** Pull, merge, apply, push. Concurrent calls share one run; a call made mid-run triggers one more pass. */
  sync(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    if (this.inflight) {
      this.again = true;
      return this.inflight;
    }
    this.inflight = (async () => {
      try {
        do {
          this.again = false;
          await this.cycle();
        } while (this.again && !this.stopped && this.status.phase !== "error" && this.status.phase !== "offline");
      } finally {
        this.inflight = null;
      }
    })();
    return this.inflight;
  }

  private save() {
    this.d.storage.save(this.meta);
  }

  private async cycle() {
    if (this.d.isActive && !this.d.isActive()) return;
    if (!this.online()) {
      this.set({ phase: "offline", pending: this.computePending() });
      return;
    }
    this.set({ phase: "syncing", error: null });
    try {
      const remote = await this.d.remote.pull();

      // Read local state only AFTER the network round trip so edits made meanwhile are never overwritten.
      if (this.d.isActive && !this.d.isActive()) {
        this.set({ phase: "idle" });
        return;
      }
      const stateNow = this.d.getState();
      const local = stateToRows(stateNow, this.d.userId);
      const merged = merge(local, remote, this.meta.base, { firstSync: !this.meta.initialized });

      const differs = TABLES.some((t) => {
        const a = new Set(local[t].map((r) => keyOf(t, r) + hashRow(r)));
        return merged.rows[t].length !== local[t].length || merged.rows[t].some((r) => !a.has(keyOf(t, r) + hashRow(r)));
      });
      this.meta.base = merged.base;
      if (differs) this.d.applyState(rowsToState(merged.rows, stateNow));
      this.save();

      await this.pushAll(merged.rows);

      this.meta.initialized = true;
      this.meta.lastSyncedAt = (this.d.now ?? Date.now)();
      this.save();
      this.failures = 0;
      this.set({ phase: "idle", error: null, lastSyncedAt: this.meta.lastSyncedAt, pending: this.computePending() });
    } catch (e) {
      this.failures++;
      const offline = !this.online() || isNetworkError(e);
      this.set({ phase: offline ? "offline" : "error", error: offline ? null : describeError(e), pending: this.computePending() });
      // Retry with backoff (5s → 5min). Changes are never lost: they stay different from `base` until accepted.
      if (this.retry) clearTimeout(this.retry);
      if (!this.stopped) this.retry = setTimeout(() => void this.sync(), Math.min(300_000, 5_000 * 2 ** Math.min(this.failures - 1, 6)));
    }
  }

  private async pushAll(rows: RowSet) {
    const plan = planPush(rows, this.meta.base);
    for (let i = 0; i < plan.ops.length; i++) {
      const op = plan.ops[i];
      await this.d.remote.push(op);
      if (op.kind === "delete") for (const k of op.keys) delete this.meta.base[op.table][k];
      for (const [t, key, h] of plan.marks[i]) this.meta.base[t][key] = h;
      this.save();
    }
  }

  /** Account data deletion: remove everything in the cloud and forget what we knew about it. */
  async wipeRemote() {
    await this.d.remote.wipe();
    this.meta = { v: 1, base: emptyBase(), initialized: false, lastSyncedAt: null };
    this.save();
  }
}
