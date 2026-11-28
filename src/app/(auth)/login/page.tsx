"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { Card } from "@/components/ui/misc";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase/client";
import { APP_NAME } from "@/components/layout/providers";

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
    <main className="flex min-h-screen items-center justify-center bg-surface px-4">
      <Card className="w-full max-w-sm space-y-4 p-6">
        <div>
          <h1 className="text-section">{APP_NAME}</h1>
          <p className="text-body text-muted">Know what matters. Do what matters. Measure your progress.</p>
        </div>
        {configured ? (
          <form onSubmit={submit} className="space-y-3">
            <Input label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            <Input label="Password" type="password" autoComplete={mode === "in" ? "current-password" : "new-password"} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} />
            {msg && (
              <p role={msg.kind === "error" ? "alert" : "status"} className={msg.kind === "error" ? "text-label text-danger" : "text-label text-success"}>
                {msg.text}
              </p>
            )}
            <Button type="submit" className="w-full" loading={busy}>
              {mode === "in" ? "Sign in" : "Create account"}
            </Button>
            <button type="button" className="w-full text-center text-body text-accent-ink" onClick={() => setMode(mode === "in" ? "up" : "in")}>
              {mode === "in" ? "New here? Create an account" : "Have an account? Sign in"}
            </button>
          </form>
        ) : (
          <div className="space-y-3 text-body text-muted">
            <p>
              Cloud accounts aren&apos;t configured for this deployment (<code>NEXT_PUBLIC_SUPABASE_URL</code> and <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> are not set), so you&apos;re in <b className="text-fg">Local Mode</b>: your data stays in this browser.
            </p>
          </div>
        )}
        <Link href="/overview" className="block rounded-xl bg-accent px-4 py-2.5 text-center text-body font-medium text-accent-fg hover:opacity-90">
          Continue in Local Mode
        </Link>
      </Card>
    </main>
  );
}
