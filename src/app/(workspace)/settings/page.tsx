"use client";

import { Bell, Cloud, Download, FlaskConical, Monitor, RefreshCw, Shield, Trash2, User } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { SyncBadge } from "@/components/layout/cloud";
import { describeError } from "@/lib/sync/engine";
import { getSupabase } from "@/lib/supabase/client";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Input, Select, Switch } from "@/components/ui/form";
import { Card } from "@/components/ui/misc";
import { ConfirmDialog } from "@/components/ui/overlay";
import { useToast } from "@/components/ui/toast";
import { useApp, type AppView } from "@/hooks/use-app";
import { setWidgetPrefs, useWidgetPrefs } from "@/hooks/use-widget-prefs";
import { CURRENCIES } from "@/lib/currency";
import { browserTimezone } from "@/lib/dates";
import { exportData, updateProfile, updateSimplePrefs, type SimplePrefs } from "@/lib/services/profile-service";
import { notificationPermission, requestNotificationPermission, type BrowserPermission } from "@/lib/services/notification-service";
import { store, useCloudUser, useSyncStatus, useWorkspace } from "@/lib/store/store";
import { WIDGET_DIMENSIONS } from "@/lib/store/store";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import type { WidgetSize } from "@/types";

export default function SettingsPage() {
  const app = useApp();
  if (!app) return null;
  return <Settings app={app} />;
}

function Section({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <Card className="p-6">
      <h2 className="mb-4 flex items-center gap-2 text-card">
        <span className="text-muted">{icon}</span>
        {title}
      </h2>
      <div className="space-y-4">{children}</div>
    </Card>
  );
}

function AccountSection() {
  const user = useCloudUser();
  const status = useSyncStatus();
  const toast = useToast();
  const [leaving, setLeaving] = useState(false);

  if (!isSupabaseConfigured()) {
    return <p className="text-body text-muted">Cloud accounts aren&apos;t configured for this deployment, so everything stays in this browser (Local Mode).</p>;
  }
  if (!user) {
    return (
      <>
        <p className="text-body text-muted">You&apos;re in Local Mode. Sign in to back up your data and use it on your other devices. Anything already in this browser can be uploaded at your first sign-in.</p>
        <Link href="/login" className="inline-flex h-10 items-center rounded-xl bg-accent px-4 text-body font-medium text-accent-fg hover:opacity-90">
          Sign in or create an account
        </Link>
      </>
    );
  }

  async function signOut() {
    setLeaving(true);
    try {
      const r = await store.detachCloud({ signOut: true });
      if (!r.ok) {
        toast.error(`${r.pending} change${r.pending === 1 ? " hasn't" : "s haven't"} reached your account yet, so you're still signed in. Check your connection and try again.`);
        return;
      }
      await getSupabase()?.auth.signOut();
      toast.success("Signed out. This browser's copy of your account was removed.");
    } finally {
      setLeaving(false);
    }
  }

  return (
    <>
      <div>
        <p className="text-body font-medium">{user.email || "Signed in"}</p>
        <SyncBadge className="-ml-2" />
      </div>
      {status?.phase === "error" && (
        <p role="alert" className="rounded-xl bg-danger/10 p-3 text-label text-danger">
          The last sync failed: {status.error}. Your changes are safe on this device and will be retried automatically.
        </p>
      )}
      {status?.phase === "offline" && <p className="text-label text-muted">You&apos;re offline. Changes are saved on this device and will upload when the connection returns.</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" icon={<RefreshCw className="h-4 w-4" />} onClick={() => store.syncNow()} loading={status?.phase === "syncing"}>
          Sync now
        </Button>
        <Button variant="ghost" onClick={signOut} loading={leaving}>
          Sign out
        </Button>
      </div>
    </>
  );
}

function Settings({ app }: { app: AppView }) {
  const p = app.state.profile;
  const toast = useToast();
  const workspace = useWorkspace();
  const [wp] = useWidgetPrefs();
  const [name, setName] = useState(p.displayName);
  const [email, setEmail] = useState(p.email);
  const [tz, setTz] = useState(p.timezone);
  const [cur, setCur] = useState(p.currency);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [perm, setPerm] = useState<BrowserPermission>("default");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [typed, setTyped] = useState("");
  const [deleting, setDeleting] = useState(false);
  const cloudUser = useCloudUser();

  useEffect(() => setPerm(notificationPermission()), []);
  const zones = useMemo(() => {
    try {
      const list = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];
      return Array.from(new Set([p.timezone, browserTimezone(), "UTC", ...list]));
    } catch {
      return [p.timezone, "UTC"];
    }
  }, [p.timezone]);

  const prefs = (patch: SimplePrefs) => store.update((s) => updateSimplePrefs(s, patch));

  function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    const r = store.run((s, c) => updateProfile(s, { displayName: name, email, timezone: tz, currency: cur }, c));
    if (!r.ok) {
      setErrors(r.error.fields ?? {});
      toast.error(r.error.message);
      return;
    }
    setErrors({});
    toast.success("Profile saved");
  }

  function download() {
    const blob = new Blob([exportData(app.state, Date.now())], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `grow-rich-${app.state.isDemo ? "demo-" : ""}export-${app.today}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Export downloaded");
  }

  async function enableBrowser() {
    const r = await requestNotificationPermission();
    setPerm(r);
    if (r === "granted") {
      prefs({ reminders: { ...p.reminders, browser: true } });
      toast.success("Browser notifications enabled");
    } else {
      prefs({ reminders: { ...p.reminders, browser: false } });
      toast.error(r === "denied" ? "Notifications are blocked in your browser settings." : r === "unsupported" ? "This browser doesn't support notifications." : "Permission wasn't granted.");
    }
  }

  const setSize = (size: WidgetSize) => {
    prefs({ defaultWidgetSize: size });
    const d = WIDGET_DIMENSIONS[size];
    setWidgetPrefs({ size, w: d.w, h: d.h });
  };

  return (
    <>
      <PageHeader title="Settings" subtitle="Make it yours." />
      <div className="mx-auto max-w-2xl space-y-6">
        <Section icon={<User className="h-5 w-5" />} title="Profile & preferences">
          <form onSubmit={saveProfile} className="space-y-4" noValidate>
            <Input label="Display name" value={name} onChange={(e) => setName(e.target.value)} error={errors.displayName} />
            <Input label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} error={errors.email} hint="Used for your profile only." />
            <Select label="Timezone" value={tz} onChange={(e) => setTz(e.target.value)} error={errors.timezone} hint="Existing activities keep the timezone they were created in, so history never shifts between days.">
              {zones.map((z) => (
                <option key={z}>{z}</option>
              ))}
            </Select>
            <Select label="Default currency" value={cur} onChange={(e) => setCur(e.target.value)} hint="No currency conversion is ever performed.">
              {Object.values(CURRENCIES).map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} · {c.name}
                </option>
              ))}
            </Select>
            <Button type="submit">Save profile</Button>
          </form>
          <hr className="border-line" />
          <div className="grid gap-4 sm:grid-cols-2">
            <Select label="Week starts on" value={String(p.weekStart)} onChange={(e) => prefs({ weekStart: Number(e.target.value) as 0 | 1 | 6 })}>
              <option value="1">Monday</option>
              <option value="0">Sunday</option>
              <option value="6">Saturday</option>
            </Select>
            <Select label="Theme" value={p.theme} onChange={(e) => prefs({ theme: e.target.value as typeof p.theme })}>
              <option value="system">System</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </Select>
            <Select label="Date format" value={p.dateFormat} onChange={(e) => prefs({ dateFormat: e.target.value as typeof p.dateFormat })}>
              <option value="DMY">31 Dec 2025</option>
              <option value="MDY">Dec 31, 2025</option>
              <option value="YMD">2025-12-31</option>
            </Select>
            <Select label="Time format" value={p.timeFormat} onChange={(e) => prefs({ timeFormat: e.target.value as typeof p.timeFormat })}>
              <option value="24h">24-hour (17:30)</option>
              <option value="12h">12-hour (5:30 PM)</option>
            </Select>
          </div>
        </Section>

        <Section icon={<Monitor className="h-5 w-5" />} title="Widget">
          <Select label="Preferred size" value={wp.size} onChange={(e) => setSize(e.target.value as WidgetSize)}>
            <option value="small">Small: next activity and top goal</option>
            <option value="medium">Medium: today&apos;s timeline</option>
            <option value="large">Large: full dashboard</option>
          </Select>
          <Switch checked={p.startInWidgetMode} onChange={(v) => prefs({ startInWidgetMode: v })} label="Open in compact widget mode" description="Applies the first time on a new device." />
          <Switch checked={p.showWidgetInWorkspace} onChange={(v) => prefs({ showWidgetInWorkspace: v })} label="Show widget over the workspace" description="Off by default so it never covers your content." />
          <Button variant="secondary" onClick={() => { setWidgetPrefs({ x: null, y: null, collapsed: false }); toast.success("Widget position reset"); }}>
            Reset widget position
          </Button>
        </Section>

        <Section icon={<Bell className="h-5 w-5" />} title="Notifications">
          <Switch checked={p.reminders.enabled} onChange={(v) => prefs({ reminders: { ...p.reminders, enabled: v } })} label="Activity reminders" description="In-app reminders appear while Grow Rich is open." />
          <Select label="Default reminder for new activities" value={String(p.reminders.defaultMinutes)} onChange={(e) => prefs({ reminders: { ...p.reminders, defaultMinutes: Number(e.target.value) } })}>
            {[0, 5, 10, 15, 30, 60].map((m) => (
              <option key={m} value={m}>
                {m === 0 ? "At start time" : `${m} minutes before`}
              </option>
            ))}
          </Select>
          <div className="rounded-xl bg-surface p-4">
            <p className="text-body font-medium">Browser notifications: {perm === "granted" && p.reminders.browser ? "on" : perm === "denied" ? "blocked" : perm === "unsupported" ? "not supported" : "off"}</p>
            <p className="mb-3 text-label text-muted">System notifications only appear while the app is open or running in the background of this browser. There is no push server, so a fully closed browser can&apos;t notify you.</p>
            {perm === "granted" && p.reminders.browser ? (
              <Button variant="secondary" size="sm" onClick={() => prefs({ reminders: { ...p.reminders, browser: false } })}>
                Turn off
              </Button>
            ) : (
              <Button variant="secondary" size="sm" onClick={enableBrowser} disabled={perm === "unsupported" || perm === "denied"}>
                Enable browser notifications
              </Button>
            )}
          </div>
        </Section>

        <Section icon={<FlaskConical className="h-5 w-5" />} title="Demo data">
          <p className="text-body text-muted">The demo workspace is a separate, clearly labelled set of sample activities, goals and a ledger. It never mixes with your real data, and its financial figures are not real records.</p>
          <div className="flex flex-wrap gap-2">
            {workspace === "real" ? (
              <Button variant="secondary" onClick={() => store.switchWorkspace("demo")}>
                Open demo workspace
              </Button>
            ) : (
              <>
                <Button variant="secondary" onClick={() => store.switchWorkspace("real")}>
                  Back to my data
                </Button>
                <Button variant="ghost" onClick={() => { store.resetDemo(); toast.success("Demo data reset"); }}>
                  Reset demo
                </Button>
              </>
            )}
          </div>
        </Section>

        <Section icon={<Cloud className="h-5 w-5" />} title="Account & sync">
          <AccountSection />
        </Section>

        <Section icon={<Shield className="h-5 w-5" />} title="Data & privacy">
          <p className="text-body text-muted">
            {cloudUser
              ? "Your records are kept on this device and synced to your account, where only you can read them (row-level security)."
              : isSupabaseConfigured()
                ? "You're in Local Mode: everything is stored only in this browser. Sign in above to back it up and use it on other devices."
                : "You're in Local Mode: everything is stored only in this browser on this device. Nothing is sent to a server, and nobody else can see it."}{" "}
            Grow Rich is a manual tracker, not a banking integration, and collects no more than you type in.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={download}>
              Export my data (JSON)
            </Button>
            <Button variant="danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => setConfirmDelete(true)}>
              Delete all my data
            </Button>
          </div>
        </Section>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => {
          setConfirmDelete(false);
          setTyped("");
        }}
        title="Delete everything?"
        description={
          cloudUser
            ? "This permanently erases all activities, goals, transactions and history from your account in the cloud AND from this device, including the demo workspace. Other devices will be empty after their next sync. Your sign-in itself is not removed. Export first if you want a copy. Type DELETE to confirm."
            : "This permanently erases all activities, goals, transactions, history and settings stored on this device, including the demo workspace. Export first if you want a copy. Type DELETE to confirm."
        }
        confirmLabel="Delete permanently"
        destructive
        loading={deleting}
        onConfirm={async () => {
          if (typed !== "DELETE") {
            toast.error("Type DELETE to confirm.");
            return;
          }
          setDeleting(true);
          try {
            await store.eraseEverything();
            setConfirmDelete(false);
            setTyped("");
            toast.success("All data deleted");
          } catch (e) {
            toast.error(`Couldn't delete your cloud data, so nothing was erased: ${describeError(e)}`);
          } finally {
            setDeleting(false);
          }
        }}
      >
        <input aria-label="Type DELETE to confirm" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Type DELETE" className="mt-3 h-11 w-full rounded-xl border border-danger bg-bg px-3 text-body focus:outline-none focus:ring-2 focus:ring-danger/30" />
      </ConfirmDialog>
    </>
  );
}
