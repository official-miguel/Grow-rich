import { createClient } from "@supabase/supabase-js";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getMessaging } from "firebase-admin/messaging";
import { timingSafeEqual } from "node:crypto";
import type { DispatchDeps, PushMessage, SendResult } from "./dispatch";

/**
 * Server-only wiring for /api/cron/push. Uses the Supabase SERVICE ROLE key and a Firebase service account:
 * both are secrets that live only in the server environment (never NEXT_PUBLIC_, never sent to the browser).
 */
export const REQUIRED_ENV = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "FIREBASE_SERVICE_ACCOUNT_JSON", "CRON_SECRET"] as const;

export function missingEnv(): string[] {
  return REQUIRED_ENV.filter((k) => !process.env[k]);
}

/** Constant-time check of "Authorization: Bearer <CRON_SECRET>". */
export function authorised(header: string | null): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || !header?.startsWith("Bearer ")) return false;
  const a = Buffer.from(header.slice(7));
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

const INVALID = new Set(["messaging/registration-token-not-registered", "messaging/invalid-registration-token", "messaging/invalid-argument"]);

export function realDeps(): DispatchDeps {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  if (!getApps().length) initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON!)) });
  const messaging = getMessaging();

  const rpc = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
    const { data, error } = await sb.rpc(fn, args);
    if (error) throw new Error(`${fn}: ${error.message}`);
    return data as T;
  };

  return {
    now: () => new Date(),
    dueReminders: (now) => rpc("due_push_reminders", { p_now: now.toISOString() }),
    claimReminder: (occurrence, minutes) => rpc("claim_push_reminder", { p_occurrence: occurrence, p_minutes: minutes }),
    dueDigests: (now) => rpc("due_goal_digests", { p_now: now.toISOString() }),
    claimDigest: (user, day, slot) => rpc("claim_goal_digest", { p_user: user, p_day: day, p_slot: slot }),
    digestGoals: (user) => rpc("digest_goal_rows", { p_user: user }),
    dueRisks: (now) => rpc("due_day_risks", { p_now: now.toISOString() }),
    claimRisk: (user, day) => rpc("claim_day_risk", { p_user: user, p_day: day }),
    riskItems: (user, day, now) => rpc("day_risk_rows", { p_user: user, p_day: day, p_now: now.toISOString() }),
    async send(token: string, msg: PushMessage): Promise<SendResult> {
      try {
        // Data-only message: the service worker builds the notification (so it can suppress reminders while the app is focused).
        await messaging.send({
          token,
          data: { kind: msg.kind, title: msg.title, body: msg.body, url: msg.url, tag: msg.tag },
          webpush: { headers: { Urgency: "high", TTL: msg.kind === "reminder" ? "3600" : "21600" } },
        });
        return "ok";
      } catch (e) {
        return INVALID.has((e as { code?: string }).code ?? "") ? "invalid-token" : "error";
      }
    },
    async dropToken(token) {
      await sb.from("push_tokens").delete().eq("token", token);
    },
  };
}
