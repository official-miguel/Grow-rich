"use client";

import { Bell, Cloud, Download, FlaskConical, Monitor, PictureInPicture2, RefreshCw, Shield, Smartphone, Trash2, User } from "lucide-react";
import { closePopOut, openPopOut, useCanPopOut, usePopOutOpen } from "@/components/widget/popout";
import { promptInstall, useInstall } from "@/hooks/use-install";
import { disablePush, enablePush, isPushConfigured, pushEnabledHere, pushSupport } from "@/lib/push/client";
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
    <Card className="p-4 sm:p-6">
      <h2 className="mb-4 flex items-center gap-2 text-card">
        <span className="text-muted">{icon}</span>
        {title}
      </h2>
      <div className="space-y-4">{children}</div>
    </Card>
  );
}

function PushSection({ p, prefs }: { p: AppView["state"]["profile"]; prefs: (patch: SimplePrefs) => void }) {
  const user = useCloudUser();
  const toast = useToast();
  const [here, setHere] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => setHere(pushEnabledHere()), []);
  const support = typeof window === "undefined" ? "ok" : pushSupport();
  const digest = p.goalDigest;

  async function turnOn() {
    const sb = getSupabase();
    if (!sb) return;
    setBusy(true);
    const r = await enablePush(sb);
    setBusy(false);
    if (r.ok) {
      setHere(true);
      toast.success("Push notifications are on for this device");
      return;
    }
    const why: Record<string, string> = {
      "not-configured": "Push isn't configured for this deployment (Firebase keys are missing).",
      unsupported: "This browser doesn't support push notifications.",
      "needs-install": "On iPhone and iPad, add Grow Rich to your Home Screen first, then open it from there.",
      denied: "Notifications are blocked in your browser settings for this site.",
      dismissed: "Permission wasn't granted.",
      "no-service-worker": "Push works in the installed or production build (the offline service worker isn't running in development).",
      failed: `Couldn't turn on push${r.detail ? `: ${r.detail}` : "."}`,
    };
    toast.error(why[r.reason]);
  }
  async function turnOff() {
    setBusy(true);
    await disablePush(getSupabase());
    setBusy(false);
    setHere(false);
    toast.success("Push notifications are off for this device");
  }

  return (
    <div className="space-y-4 rounded-xl bg-surface p-4">
      <div>
        <p className="text-body font-medium">Push notifications: {here ? "on for this device" : "off"}</p>
        <p className="text-label text-muted">Delivered by Firebase even when Grow Rich is closed. Needs an account (so the server knows your goals) and permission on each device.</p>
      </div>
      {!isPushConfigured() ? (
        <p className="text-label text-muted">Not configured for this deployment: the Firebase keys aren&apos;t set.</p>
      ) : !user ? (
        <p className="text-label text-muted">Sign in (see Account &amp; sync) to enable push.</p>
      ) : support === "needs-install" ? (
        <p className="text-label text-muted">On iPhone/iPad, add Grow Rich to your Home Screen and open it from there to enable push.</p>
      ) : support === "unsupported" ? (
        <p className="text-label text-muted">This browser doesn&apos;t support push notifications.</p>
      ) : here ? (
        <Button variant="secondary" size="sm" onClick={turnOff} loading={busy}>
          Turn off on this device
        </Button>
      ) : (
        <Button size="sm" onClick={turnOn} loading={busy}>
          Turn on push notifications
        </Button>
      )}
      <hr className="border-line" />
      <Switch
        checked={digest.enabled}
        onChange={(v) => prefs({ goalDigest: { ...digest, enabled: v } })}
        label="Goals check-in, morning and evening"
        description="One notification each time, listing all your active goals from most serious (critical) to least."
      />
      {digest.enabled && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Morning at" type="time" value={digest.morning} onChange={(e) => e.target.value && prefs({ goalDigest: { ...digest, morning: e.target.value } })} />
          <Input label="Evening at" type="time" value={digest.evening} onChange={(e) => e.target.value && prefs({ goalDigest: { ...digest, evening: e.target.value } })} />
        </div>
      )}
      <Switch
        checked={p.dayRisk.enabled}
        onChange={(v) => prefs({ dayRisk: { ...p.dayRisk, enabled: v } })}
        label="Warn me when my day is at risk"
        description="One evening notification, only if required activities are still open, so you can save your chain before it breaks."
      />
      {p.dayRisk.enabled && <Input label="Warn me at" type="time" value={p.dayRisk.at} onChange={(e) => e.target.value && prefs({ dayRisk: { ...p.dayRisk, at: e.target.value } })} />}
      <p className="text-label text-muted">Times use your profile timezone ({p.timezone}). Activity reminders are separate and arrive before each activity starts.</p>
    </div>
  );
}

function InstallSection() {
  const { canPrompt, standalone, ios } = useInstall();
  const canPop = useCanPopOut();
  const popped = usePopOutOpen();
  const toast = useToast();

  async function install() {
    const r = await promptInstall();
    if (r === "accepted") toast.success("Installing Grow Rich…");
  }
  async function pop() {
    const r = await openPopOut();
    if (r === "blocked") toast.error("The browser blocked the pop-out window. Try again from a click.");
  }

  return (
    <>
      <div className="space-y-2">
        <p className="text-body font-medium">Home screen / desktop app</p>
        {standalone ? (
          <p className="text-body text-muted">Grow Rich is installed on this device and opens in its own window.</p>
        ) : canPrompt ? (
          <>
            <p className="text-body text-muted">Add Grow Rich to your home screen or desktop. It opens full-screen like an app and works offline.</p>
            <Button icon={<Download className="h-4 w-4" />} onClick={install}>
              Install Grow Rich
            </Button>
          </>
        ) : ios ? (
          <p className="text-body text-muted">On iPhone or iPad, open this page in Safari, tap the Share button, then choose <b className="text-fg">Add to Home Screen</b>.</p>
        ) : (
          <p className="text-body text-muted">
            In Chrome or Edge, use the install icon at the right of the address bar (or the browser menu → <b className="text-fg">Install app</b>). On Android, use the menu → <b className="text-fg">Add to Home screen</b>.
          </p>
        )}
      </div>
      <hr className="border-line" />
      <div className="space-y-2">
        <p className="text-body font-medium">Floating widget on your laptop</p>
        {canPop ? (
          <>
            <p className="text-body text-muted">Pop the widget out into its own small window that stays on top of your other apps.</p>
            <Button variant="secondary" icon={<PictureInPicture2 className="h-4 w-4" />} onClick={() => (popped ? closePopOut() : void pop())}>
              {popped ? "Close pop-out" : "Pop out widget"}
            </Button>
          </>
        ) : (
          <p className="text-body text-muted">The always-on-top pop-out needs desktop Chrome or Edge. It isn&apos;t available on phones, Safari or Firefox.</p>
        )}
      </div>
      <p className="rounded-xl bg-surface p-3 text-label text-muted">
        Honest limit: a website can&apos;t place a widget on a phone&apos;s home screen or in the Windows widgets panel. Those need a native app. What you get here is the home-screen icon (installed app) plus the pop-out window on desktop Chrome/Edge.
      </p>
    </>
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
      await disablePush(getSupabase()); // this device must stop receiving this account's pushes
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
      <PageHeader eyebrow="Preferences" title="Settings" subtitle="Make it yours." />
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

        <Section icon={<Smartphone className="h-5 w-5" />} title="Install & floating widget">
          <InstallSection />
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
          <PushSection p={p} prefs={prefs} />
          <div className="rounded-xl bg-surface p-4">
            <p className="text-body font-medium">Browser notifications:{perm === "granted" && p.reminders.browser ? "on" : perm === "denied" ? "blocked" : perm === "unsupported" ? "not supported" : "off"}</p>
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
            await disablePush(getSupabase());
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
