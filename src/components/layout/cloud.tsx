"use client";

import { Check, Cloud, CloudOff, Loader2, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { ConfirmDialog } from "@/components/ui/overlay";
import { store, useCloudUser, useImportOffer, useSyncStatus, useWorkspace } from "@/lib/store/store";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase/client";
import { cn } from "@/lib/cn";

/** Keeps the store in step with the Supabase session (sign-in, sign-out, token refresh, expired session). */
export function CloudBridge() {
  useEffect(() => {
    const sb = getSupabase();
    if (!sb) return;
    const { data } = sb.auth.onAuthStateChange((event, session) => {
      const u = session?.user;
      if (u) store.attachCloud({ id: u.id, email: u.email ?? "" });
      else if ((event === "INITIAL_SESSION" || event === "SIGNED_OUT") && store.onAccountCopy) void store.detachCloud({ signOut: false });
    });
    return () => data.subscription.unsubscribe();
  }, []);
  return null;
}

/** First sign-in on a browser that already holds Local Mode data. */
export function ImportPrompt() {
  const offer = useImportOffer();
  const user = useCloudUser();
  const count = offer ? offer.series.length + offer.goals.length : 0;
  return (
    <ConfirmDialog
      open={!!offer}
      onClose={() => store.resolveImport(false)}
      onConfirm={() => store.resolveImport(true)}
      title="Upload this browser's data?"
      description={`This browser has ${count} ${count === 1 ? "activity or goal" : "activities and goals"} saved in Local Mode. Upload them to ${user?.email || "your account"} so they sync across your devices? If you skip, your account only gets what is already in the cloud, and the local copy stays here untouched.`}
      confirmLabel="Upload my data"
    />
  );
}

function ago(ms: number, now = Date.now()) {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

/** Compact sync indicator. Never colour alone: every state has an icon and words. */
export function SyncBadge({ className, showSignIn = true }: { className?: string; showSignIn?: boolean }) {
  const status = useSyncStatus();
  const user = useCloudUser();
  const workspace = useWorkspace();
  if (!isSupabaseConfigured()) return null;
  if (!user) {
    return showSignIn ? (
      <Link href="/login" className={cn("inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-label text-muted hover:bg-surface hover:text-fg", className)}>
        <CloudOff className="h-3.5 w-3.5" aria-hidden /> Local only · Sign in to sync
      </Link>
    ) : null;
  }
  if (workspace === "demo") {
    return (
      <span className={cn("inline-flex items-center gap-1.5 px-2 py-1 text-label text-muted", className)}>
        <Cloud className="h-3.5 w-3.5" aria-hidden /> Demo data is never synced
      </span>
    );
  }
  const s = status ?? { phase: "idle" as const, pending: 0, lastSyncedAt: null, error: null };
  let icon = <Check className="h-3.5 w-3.5 text-success" aria-hidden />;
  let text = s.lastSyncedAt ? `Synced ${ago(s.lastSyncedAt)}` : "Connected";
  if (s.phase === "syncing") {
    icon = <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden />;
    text = "Syncing…";
  } else if (s.phase === "offline") {
    icon = <CloudOff className="h-3.5 w-3.5" aria-hidden />;
    text = s.pending ? `Offline · ${s.pending} waiting` : "Offline";
  } else if (s.phase === "error") {
    icon = <TriangleAlert className="h-3.5 w-3.5 text-danger" aria-hidden />;
    text = "Sync problem";
  } else if (s.pending) {
    icon = <Cloud className="h-3.5 w-3.5" aria-hidden />;
    text = `${s.pending} to sync`;
  }
  return (
    <span role="status" className={cn("inline-flex items-center gap-1.5 px-2 py-1 text-label text-muted", className)} title={s.error ?? undefined}>
      {icon}
      {text}
    </span>
  );
}
