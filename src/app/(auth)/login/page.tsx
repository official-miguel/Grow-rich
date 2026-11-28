"use client";

import { CalendarClock, Check, Flame, Mic } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { Ring } from "@/components/ui/misc";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase/client";
import { APP_NAME } from "@/components/layout/providers";
import { cn } from "@/lib/cn";

/** Decorative sample cards (never real data): a taste of the app behind the sign-in sheet. */
function Tile({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("rounded-3xl p-3.5 shadow-card", className)}>{children}</div>;
}

function Collage() {
  const white = "border border-line bg-elevated";
  return (
    <div aria-hidden className="mx-auto grid h-[430px] max-w-md grid-cols-3 gap-3 overflow-hidden px-4 [mask-image:linear-gradient(to_bottom,black_52%,transparent_100%)] md:h-[400px]">
      <div className="space-y-3">
        <Tile className="ink-card relative">
          <span className="ink-fx" />
          <p className="eyebrow relative z-10 text-[9px] text-accent">Today</p>
          <div className="relative z-10 mt-2 flex items-center gap-2">
            <Ring value={75} size={46} stroke={5} label="Sample" onInk>
              75%
            </Ring>
            <p className="text-[11px] font-semibold leading-4">3 of 4 done</p>
          </div>
        </Tile>
        <Tile className={white}>
          <p className="eyebrow text-[9px] text-accent-ink">Required</p>
          <div className="mt-1 flex items-center justify-between gap-2">
            <div>
              <p className="text-[13px] font-bold leading-4">Gym</p>
              <p className="text-[10px] text-muted">6:00 pm</p>
            </div>
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#0A0A0A] text-accent">
              <Check className="h-4 w-4" strokeWidth={3} />
            </span>
          </div>
        </Tile>
        <Tile className="bg-accent text-accent-fg">
          <Mic className="h-5 w-5" />
          <p className="mt-2 text-[12px] font-semibold leading-4">&ldquo;Gym tomorrow at 6, every Monday&rdquo;</p>
        </Tile>
      </div>

      <div className="mt-10 space-y-3">
        <Tile className="relative overflow-hidden bg-gradient-to-br from-[#0A0A0A] via-[#0E3B14] to-[#1C7F1C] text-white">
          <span className="eyebrow inline-block rounded-full bg-white/95 px-2 py-0.5 text-[8px] text-[#0A0A0A]">On track</span>
          <p className="mt-3 text-[17px] font-bold leading-5 tabular">KSh 75,000</p>
          <p className="text-[10px] text-white/70">of 300,000</p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/20">
            <div className="h-full w-1/4 rounded-full bg-accent" />
          </div>
        </Tile>
        <Tile className={white}>
          <Flame className="h-5 w-5 text-warning" />
          <p className="mt-1 text-[22px] font-bold leading-6 tabular">14</p>
          <p className="text-[10px] text-muted">day streak</p>
        </Tile>
        <Tile className={white}>
          <p className="text-[26px] font-bold leading-7 tabular">83%</p>
          <p className="eyebrow text-[9px] text-muted">Last week</p>
        </Tile>
      </div>

      <div className="mt-4 space-y-3">
        <Tile className="relative overflow-hidden bg-gradient-to-br from-[#0A0A0A] via-[#2A1F66] to-[#7C5CFF] text-white">
          <p className="eyebrow text-[9px] text-white/80">Learning</p>
          <p className="mt-2 text-[13px] font-bold leading-4">Read 12 books</p>
          <p className="text-[10px] text-white/70">3 of 12</p>
        </Tile>
        <Tile className={white}>
          <CalendarClock className="h-5 w-5 text-[#2E6BFF]" />
          <p className="mt-1 text-[11px] font-semibold leading-4">Moved to tomorrow</p>
          <p className="text-[10px] text-muted">One tap</p>
        </Tile>
        <Tile className="ink-card relative">
          <span className="ink-fx" />
          <p className="wordmark relative z-10 text-[22px] leading-6">Know what matters.</p>
        </Tile>
      </div>
    </div>
  );
}

export default function LoginPage() {
  const configured = isSupabaseConfigured();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"in" | "up">("in");
  const [msg, setMsg] = useState<{ kind: "error" | "info"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const sb = getSupabase();
    if (!sb) return;
    setBusy(true);
    setMsg(null);
    const { data, error } = mode === "in" ? await sb.auth.signInWithPassword({ email, password }) : await sb.auth.signUp({ email, password });
    setBusy(false);
    if (error) {
      setMsg({ kind: "error", text: error.message });
    } else if (data.session) {
      // The auth bridge (components/layout/cloud.tsx) attaches the account and starts syncing.
      router.push("/overview");
    } else {
      setMsg({ kind: "info", text: "Check your email to confirm your account, then sign in." });
    }
  }

  return (
    <main className="relative min-h-screen overflow-hidden bg-bg">
      <header className="px-6 pb-5 pt-10 text-center">
        <h1 className="wordmark text-[52px] leading-none">{APP_NAME}</h1>
        <span className="mx-auto mt-2 block h-[2px] w-16 rounded-full bg-accent" aria-hidden />
        <p className="eyebrow mt-3 text-muted">Know what matters. Do what matters.</p>
      </header>

      <Collage />

      <section className="safe-bottom fixed inset-x-0 bottom-0 z-10 mx-auto max-w-md rounded-t-[32px] border border-line bg-elevated px-6 pb-7 pt-3 shadow-float md:relative md:-mt-24 md:mb-12 md:rounded-[32px]">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-line" aria-hidden />
        <h2 className="text-[26px] font-bold leading-8 tracking-tight">{configured ? (mode === "in" ? "Welcome back" : "Create your account") : "Welcome"}</h2>
        <p className="mt-1 text-body text-muted">{configured ? "Sign in to sync your plans and goals across devices." : "Your plans and goals are kept on this device. No account needed."}</p>

        {configured ? (
          <form onSubmit={submit} className="mt-4 space-y-3">
            <Input label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required className="rounded-full px-4" />
            <Input label="Password" type="password" autoComplete={mode === "in" ? "current-password" : "new-password"} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} className="rounded-full px-4" />
            {msg && (
              <p role={msg.kind === "error" ? "alert" : "status"} className={msg.kind === "error" ? "text-label text-danger" : "text-label text-success"}>
                {msg.text}
              </p>
            )}
            <Button type="submit" variant="ink" size="lg" className="w-full" loading={busy}>
              {mode === "in" ? "Sign in" : "Create account"}
            </Button>
            <button type="button" className="w-full text-center text-body font-semibold text-accent-ink" onClick={() => setMode(mode === "in" ? "up" : "in")}>
              {mode === "in" ? "New here? Create an account" : "Have an account? Sign in"}
            </button>
          </form>
        ) : null}

        <Link
          href="/overview"
          className={cn(
            "mt-4 flex h-12 w-full items-center justify-center rounded-full text-[15px] font-semibold transition-opacity hover:opacity-90",
            configured ? "border border-line bg-bg text-fg" : "bg-[#0A0A0A] text-white",
          )}
        >
          {configured ? "Continue in Local Mode" : "Get started"}
        </Link>
        <p className="mt-3 text-center text-label text-muted">{configured ? "Local Mode keeps your data in this browser only." : "To sync across devices, add the Supabase keys in the app settings of your deployment."}</p>
      </section>
    </main>
  );
}
