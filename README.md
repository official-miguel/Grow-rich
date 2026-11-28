# Grow Rich

> Know what matters. Do what matters. Measure your progress.

A personal productivity app built around a **floating widget** that expands into a full workspace.
Activities with deadlines, exact-money financial goals, explicit-progress personal goals, and a
**consistency chain** where one missed required activity makes the whole day red.

To rename the app, change `APP_NAME` in `src/components/layout/providers.tsx` (plus `public/manifest.webmanifest`, `src/app/layout.tsx` metadata).

## Quick start

```bash
npm install
npm run dev          # http://localhost:3000
npm test             # 213 tests (domain, SQL + sync + push on a real Postgres engine, UI)
npm run typecheck && npm run lint && npm run build
```

With no environment variables the app runs in **Local Mode** (data in this browser's `localStorage`, nothing
sent anywhere). With the two Supabase variables set you can also sign in and sync (see "Cloud sync"). Use **Settings → Demo data** (or the Overview
welcome card) to load a clearly-labelled sample workspace that never mixes with real data.

### Environment variables (optional)

Copy `.env.example` to `.env.local`.

| Variable | Where used | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | browser | public |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | browser | public; safe because every table has RLS |
| `SUPABASE_SERVICE_ROLE_KEY` | server only | **never** `NEXT_PUBLIC_`; currently unused by client code |

## Architecture

```
src/
  app/(workspace)/…      overview, activities, goals (money + personal; /financial-goals and /personal-goals redirect), chain, insights, settings
  app/(auth)/login       sign-in (active only when Supabase env vars are set)
  components/ui          Button, Input, Select, Switch, Segmented, Overlay (dialog/drawer), Confirm, Toast, Menu, Progress, Ring, Empty, Skeleton
  components/widget      FloatingWidget (drag, resize, S/M/L tiers, minimise, expand)
  components/{activities,goals,consistency,layout}
  features/              PURE domain rules (no React, no I/O)
    activities/schedule.ts        recurrence generation, deadline policy, display status
    consistency/{evaluate,streaks}.ts   day evaluation + streak maths
    financial-goals/calc.ts       net/remaining/percent, widget goal selection
    personal-goals/progress.ts    explicit progress rules per measurement type
    insights/stats.ts
  lib/
    dates/                timezone-aware helpers (Intl only; DST-safe)
    currency/             integer minor units, string parsing, BigInt percentages
    validation/schemas.ts zod schemas (the same ones run on every mutation)
    services/             state-in → state-out mutations: activity, financial, goal, consistency, notification, profile, demo
    store/store.ts        persistence boundary (localStorage), workspaces, tick, cross-tab sync
    supabase/client.ts    auth client boundary
supabase/migrations/0001_init.sql   schema + constraints + triggers + atomic functions + RLS
public/                   manifest, icon, service worker
tests/
```

**Single source of truth.** The widget and the full workspace read the same `AppState` through the same
hooks and mutate it through the same services. Nothing is implemented twice.

**Services are pure** (`(state, input, ctx) → Result`), so the rules are unit-testable without a browser
and could run unchanged behind a server route. The store is the only place that touches storage: it keeps
the device copy and, when signed in, hands the same state to the sync engine (see "Cloud sync").

### Quick add and repeating things

The bar at the top of Overview, Activities and the large widget adds an activity from one line, and shows what it understood as chips before anything is created:

`Gym 6-7pm every mon wed fri !high remind 15m @Fitness` · `Call bank tomorrow 10am` · `Run 6am for 45m daily` · `Report fri !critical` · `Rent monthly optional`

Time (`6pm`, `18:30`, `6-7pm`, `at 6`, `for 2h`), date (`today`, `tomorrow`, `fri`, `next fri`, `2026-12-01`), repeat (`daily`, `weekdays`, `weekly`, `monthly`, `every mon wed`), `optional`/`required`, `!critical|high|medium|low`, `remind 10m`/`no reminder`, `@place`. No end time means the normal deadline rule (end of day), not a one-hour block. A bare `at 6` reads 1–6 as evening and 7–11 as morning; say `7pm` to be explicit. Typing a title also offers **earlier activities to repeat**: pick one and it keeps its time, length, priority, place, reminder and repeat, and anything else you type overrides it. A finished or missed one-off activity has **Do again tomorrow**. The parser is `src/features/activities/quick-add.ts` (pure, tested); creation goes through the same `createActivity` rules as the full form.

### Look and feel

The app uses the **Trillionaire Designs** brand (the same system as official-miguel.vercel.app and the company site): **white first**, ink `#0A0A0A` text, signature lime `#32CD32`, Inter, a Grand Hotel script wordmark, pill buttons and 18px cards. Light is the default (it no longer follows the device setting; dark is still available in Settings and uses the brand's own dark palette). Colour tokens live in `src/styles/globals.css`.

Lime fails contrast as text on white, so the app uses lime for fills, bars and the active tab (with ink text on it, as the brand does) and a darker brand green `#1C7F1C` (`text-accent-ink`) for green text and focus rings. Progress bars and rings are lime on a light track and always carry a number beside them.

**App-style screens** (inspired by modern shopping and lifestyle apps, mapped onto your day): the home screen is a greeting with your name in the script face, a search-style quick-add bar with a mic, a dark **focus card** (what is next, *Mark done*, one-tap move, streak), round **"Your spaces"** shortcuts tinted with the brand's service colours, the day as **numbered steps** with a dark *Day progress / Complete next* bar, and **goal cards** with a tag (*On track*, *Behind*…) and a ring. Detail screens on a phone are bottom sheets with a grab handle, a round back button, a centred title and a sticky action bar; adding money uses selectable amount pills and a bar that reads *Add · KSh 5,250.00*. The welcome/sign-in screen (`/login`) shows sample cards behind a sheet. The sample cards on it are decorative, not your data. Shared pieces: `src/components/ui/app-bits.tsx`, `.ink-card` and `.eyebrow` in `globals.css`.

Desktop: sidebar with the wordmark, a lime pill for the current page, a top bar offering quick add on every page that does not already have it, and **N** to add from anywhere. Mobile: a floating ink dock (Home, Plan, a lime **+** for quick add with voice in the middle, Money, My Chain) and a round *More* button for the rest. The layout was checked at 390 px and 1280 px.

### Things the app does for you

The design rule is **do it automatically, or make it one tap**. Nothing below changes your records behind your back: the app computes, suggests and pre-fills, and you confirm.

| What | How it saves you effort |
|---|---|
| Quick add (press **N** anywhere) | One line creates an activity; see "Quick add" above. N opens it from any page, and it is ignored while you are typing in a field or have a dialog open. |
| Starter routines | On a new, empty app: one tap adds a routine (plan and wrap up, exercise, money check-in, weekly review). They are all optional, so they never touch the chain until you make one required. |
| Day-at-risk push | The evening warning described under Push notifications. |
| Weekly review | Every week Overview shows last week by itself: done vs missed, change on the week before, green/red days, best and hardest day, the activity you miss most, one suggestion. Nothing to fill in; "Got it" hides it until next week. |
| Goal pace | A savings goal says whether it is on track, behind or past its date, what a week of saving needs, and when the current pace would finish it. Computed from the ledger only. |
| One-tap contributions | The Add money form offers "Needed per week", "Same as last time" and "The rest". They only fill the amount field; nothing is recorded until you press Record. Money is never moved automatically. |
| Voice entry | The mic button in quick add (Chrome, Edge, Safari; hidden where the browser has no speech recognition, e.g. Firefox). Say "Add a task called gym tomorrow at six thirty p.m. for an hour every Monday and Friday, high priority, remind me fifteen minutes before"; it is cleaned up (`src/features/activities/speech.ts`) and put in the same box so you see the chips and confirm. Speaking never adds anything by itself. The mic is **patient** for slow speakers: it waits up to 10 seconds for the first word, keeps listening through pauses, and only stops after about 4 quiet seconds (or when you tap the square), for at most 90 seconds. If the browser ends the session early it quietly starts again and keeps your words (`SPEECH_PATIENCE` in `src/hooks/use-speech.ts`). **Privacy:** the browser's own speech service transcribes the audio, and in Chrome and Edge that means the audio goes to Google or Microsoft. Nothing is sent to this app's servers. |
| Reschedule in one tap | Every open activity row has a calendar button: *In 1 hour*, *This evening*, *Tomorrow*, *Next week*, or *Pick date and time*. The original stays in history as rescheduled. Finished and past-deadline activities still cannot move (that is what keeps a missed day honest); use a correction, or *Do again tomorrow*. |
| One Goals page | Money goals (green, wallet icon, you save toward an amount) and personal goals (purple, target icon, milestones, quantity, time or done) live on `/goals`. Two summary cards, an **All / Money / Personal** switch (`/goals?type=money` or `?type=personal` open straight on one kind), an **Active / Completed / Archived** switch, and "All" groups them under their own headings. **New goal** first asks "What kind of goal?" in plain words. Old links to `/financial-goals` and `/personal-goals` redirect. |
| Rest days | Say in advance that a day does not count (rest, sick, travel). Required activities on it are ignored, so the chain neither breaks nor grows, and a missed one is not counted in insights. Rules that keep it honest: **declared ahead** (today or later only; a past day can never be changed), **today only while nothing required is done or missed yet**, **2 a month**, and cancelling is allowed until the day is over. Take one from My Chain (calendar day, or *Plan one*), the home screen's Consistency card, or quick add: *"rest day tomorrow"*, *"sick day fri"*, *"day off"*. The evening day-at-risk push stays silent on a rest day (migration `0006`). Stored in the profile preferences, so it syncs with them (last write wins, like the other preferences). |
| Do again tomorrow | One tap re-creates a finished or missed one-off activity for tomorrow. |
| Backfill and recurrence | Recurring activities create themselves 60 days ahead; days you did not open the app are back-filled honestly. |

### Product decisions (documented, deliberate)

| Topic | Decision |
|---|---|
| **Deadline policy** | An activity's deadline is its **end time**. With no end time, the deadline is **the end of the local day (23:59:59.999)** in the occurrence's own timezone. Starting late never makes something "missed". |
| **Late completion** | After the deadline a normal completion is refused. The user can record an **audited correction** (reason required). It's flagged everywhere and revises the stored day snapshot (revision +1, audit-logged). |
| **Locked history** | Occurrences that are completed, cancelled, rescheduled or past their deadline can't be edited, cancelled or rescheduled. So "make it optional" can never erase a miss. |
| **New activities** | Must start today or later and not already be over, so you can't add a past required activity and instantly (unfairly) redden a day. Gaps from not opening the app are back-filled honestly. |
| **Neutral days** | Days with no eligible required activity are **neutral**: not green, and they neither extend nor break a streak. Pending/future are ignored. Red resets to 0. |
| **Streaks** | Always derived from daily results; there is no stored counter. |
| **Eligible** | required ∧ not cancelled ∧ not rescheduled-away. A rescheduled copy counts on its new date. |
| **Recurrence** | Occurrences are materialised **60 days ahead** (cap 400, ≤800 per call), idempotently by `(series, slot date)`. Edit scopes: this occurrence / this and future (series split) / entire series, never touching finished occurrences. |
| **Money** | Integer minor units, parsed from strings (no floats). `1.005 KES` is rejected, not rounded. Percent via BigInt. Currency is locked after the first transaction; **no conversion** anywhere. |
| **Ledger** | Append-only. Mistakes are fixed by a **reversing adjustment** linked to the original (one reversal each). Idempotency keys stop double-submits. Goals auto-complete at target and re-open if reversed below it; overfunding is preserved. |
| **Activity → goal** | Completing an activity **never** changes goal progress. A toast offers "Record contribution" / "Log progress" and the user confirms the amount. |
| **Widget goal** | Active only → pinned → priority → nearest deadline → most recently opened. |
| **Reminders** | In-app toasts while the app is open; system notifications only if the browser grants permission. No push server exists, so a fully closed browser can't notify. |

### Database (Supabase / Postgres)

`supabase/migrations/0001_init.sql` defines `profiles`, `activities`, `activity_series`, `activity_occurrences`,
`activity_completions`, `goals`, `goal_milestones`, `financial_transactions`, `progress_entries`,
`daily_consistency`, `reminders`, `audit_logs` with UUID keys, timestamptz, IANA timezone storage,
and:

* **RLS on every table**, owner-only. Ledgers/audit are insert+select only; the API role has no UPDATE/DELETE privilege and triggers block everyone else.
* **Composite FKs `(id, user_id)`** so a row can't reference another user's parent.
* `UNIQUE(occurrence_id)` on completions (no duplicate completions), partial unique indexes for idempotency keys, one reversal per transaction, one pinned goal per user.
* Triggers compute `deadline_at` in the occurrence's timezone and reject late non-correction completions.
* `complete_occurrence()` and `record_transaction()` are atomic and idempotent (the goal row is locked so balance checks are race-free).

`tests/database.test.ts` runs this exact file on an in-process Postgres (PGlite) and verifies constraints,
triggers, the functions and RLS with two users.

Migrations, in order: `0001_init.sql` (schema, RLS, triggers, atomic functions), `0002_harden_functions.sql` (pinned `search_path`, signup trigger not callable over REST: Supabase advisor fixes), `0003_sync_columns.sql` (`goals.events`, `profiles.prefs`, `audit_logs.client_id`, and a rule letting ON DELETE CASCADE remove append-only rows when an owner deletes their data). `supabase/legacy/drop_legacy_schema.sql` is a one-off used on the project this app was first connected to, which held an older draft schema; a fresh project does not need it.

### Cloud sync

The device copy is the working copy (instant, works offline). When signed in, `src/lib/sync` reconciles it with Supabase in the background:

* **Row space** (`rows.ts`): state ↔ database rows, lossless (tested). The app's "series" is one `activities` + one `activity_series` row with the same id.
* **Three-way merge** (`merge.ts`): local rows vs remote rows vs `base` (a hash of each row as of the last successful sync). Only-local change → pushed; only-remote → taken; both → newer `updated_at` (higher `revision` for day snapshots); deletions propagate unless the other side edited the row. Repairs what the database would reject: duplicate recurrence slots generated independently on two devices, a second completion for one occurrence, two pinned goals, dangling references.
* **Offline queue = `base`**: pending work is "rows that differ from `base`", persisted per account in `localStorage`, so it survives reloads and is retried with backoff. Writes are idempotent (upserts / `ON CONFLICT DO NOTHING`), ordered to satisfy foreign keys and the single-pin index.
* **Never synced**: the demo workspace; reminder fired-state; this browser's notification opt-in.
* **First sign-in on a browser holding Local Mode data** asks before uploading it; the first sync waits for that answer so uploaded and downloaded data are merged, not overwritten.
* **Sign-out** pushes pending changes first (refuses if some cannot be sent) and then removes the account's copy from this browser.

### Push notifications (Firebase Cloud Messaging)

Three kinds, all delivered even when the app is closed:

* **Goals check-in, twice a day.** One notification each morning and evening (default 08:00 and 20:00 in the profile timezone, editable in Settings) that lists **every active goal in one message, most serious first**: priority (critical → high → medium → low), then nearest deadline, then least complete. Each line carries priority, title, percent and due date, e.g. `Critical · Emergency fund — 45% · due in 20 days`. It never stacks (same notification tag) and is sent at most once per slot per local day.
* **Day at risk**, once per local day (default 21:00, editable in Settings, can be switched off). Sent **only while required activities are still open**, so it is silent on a finished or empty day. It lists what is open with its deadline and says what is at stake, e.g. `Your 14-day chain breaks if they stay open tonight.` The streak shown is counted from the synced daily results (green days since the last red, neutral days ignored). Same tag every day, claimed once per user per local day (`push_risk_sent`).
* **Activity reminders**, N minutes before each activity that has a reminder. Shown only when the app isn't focused (the in-app toast covers that case).

How it works: the browser registers an FCM token (`register_push_token`, owner-only) → a scheduler calls `GET /api/cron/push` every minute with `Authorization: Bearer $CRON_SECRET` → the route asks Postgres which reminders/digests are due (`due_push_reminders`, `due_goal_digests`, `due_day_risks`, locked to the service role), claims each atomically (`push_sent`, `push_digest_sent`, `push_risk_sent`), and sends through the Firebase Admin SDK. Delivery is at-most-once. Dead tokens are deleted automatically; sign-out and "delete all my data" remove this device's token.

**To turn it on (needs your Firebase project; none of these values exist in this repo):**
1. Firebase console → create a project → add a **Web app** → copy `apiKey`, `projectId`, `messagingSenderId`, `appId` into `NEXT_PUBLIC_FIREBASE_*`.
2. Project settings → Cloud Messaging → **Web Push certificates** → generate a key pair → `NEXT_PUBLIC_FIREBASE_VAPID_KEY`.
3. Project settings → **Service accounts** → Generate new private key → put the JSON on one line in `FIREBASE_SERVICE_ACCOUNT_JSON` (server env only).
4. Supabase → Project settings → API → `service_role` key → `SUPABASE_SERVICE_ROLE_KEY` (server env only). Set `CRON_SECRET` to a long random string.
5. Run the schedule every minute. Vercel Cron runs per-minute only on a paid plan (Hobby is once a day), so on Hobby use Supabase `pg_cron` + `pg_net` (`select net.http_get('https://YOUR-DOMAIN/api/cron/push', headers := jsonb_build_object('Authorization','Bearer YOUR_CRON_SECRET'))` on `* * * * *`) or any external pinger.
6. Deploy over HTTPS (push needs it), install/open the production build, sign in, Settings → Notifications → **Turn on push notifications**. iPhone/iPad only receive web push in the installed Home Screen app. Push does not run in `npm run dev` (the service worker is production-only).

#### Deploying and first sign-in (acceptance checklist)

1. Migrations `0001`–`0006` applied (`0001`–`0005` are on the connected project; `0006` rest days still needs applying). Run `get_advisors` / the Supabase dashboard linter afterwards.
2. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` (the publishable key) in `.env.local` and in Vercel → Environment Variables. Never put the service-role key in a `NEXT_PUBLIC_` variable.
3. Supabase → Authentication → URL Configuration: set the Site URL and add redirect URLs for `http://localhost:3000` and your Vercel domain (the confirmation email links back there). Consider enabling leaked-password protection.
4. `npm run dev`, open `/login`, create an account, confirm the email, sign in. You should see the "Upload this browser's data?" prompt only if Local Mode data exists. Then: Settings → Account & sync shows "Synced just now"; create an activity and a goal, open the Supabase table editor and confirm the rows appear under your user; open the app in a second browser, sign in, and confirm the same data arrives; go offline, make a change, go online, and confirm it uploads.
5. `vercel --prod` (or connect the repo). No other build settings are needed (`next build`).

## Testing report

Run `npm test` (the two database suites take a few minutes). Latest run: **213 tests passing** in 23 files.

| Area | What is verified |
|---|---|
| Dates/timezones | cross-timezone day boundaries, DST gap (23h day) and fall-back (25h day), month clamping |
| Money | no float error (0.1+0.2), excess precision rejected, zero-decimal currencies, formatting, BigInt percent |
| Activities | creation + validation, recurrence (daily/interval/weekly/monthly/until), windowed = filtered-full, bounded generation, gap back-fill, completion, duplicate prevention, late-completion rules, undo, deadline policy, reschedule/cancel + audit, edit scopes (occurrence/future/series), locked history, timezone integrity |
| Financial | net/remaining/percent, overfunded, decimal precision, zero target, idempotency, over-withdrawal, reversal & reopen, priority + pin selection |
| Consistency | green, red (single & multiple), red-beats-pending, pending, future, optional, neutral, cancelled, rescheduled, determinism, DST deadline, snapshot revisions on correction, streak rules (neutral/pending/red) |
| Insights | counts and rates derived from records |
| SQL (PGlite) | constraints, deadline trigger, idempotent completion/transaction, append-only, auto-complete, RLS isolation, cross-user FK attacks |
| Push selection (PGlite + fakes) | due reminders/digests/day-at-risk by the user's local time, bad timezones/times skipped, once-only claims, token ownership, server-only lock-down, day-at-risk only while required work is open and with the right streak |
| Quick add | every syntax form above, numbers in titles left alone, impossible dates ignored, results pass the real schema, templates keep time/length, the bar in jsdom (preview, create, refuse, repeat) |
| Sync (in-memory server) | lossless row mapping, upload-once/no-resend, two-device propagation incl. completion and undo, duplicate recurrence slots, single pin across devices, offline queue then recovery, server rejection surfaced |
| Sync (real migrations, RLS on) | the real adapter + engine push a full demo workspace through every constraint/trigger, a second device reads it back identically, edits/reversals/reschedule/cancel/undo round-trip, two users stay isolated, forged cross-user writes are refused, ledger deletes are refused, account-data deletion cascades |
| UI (jsdom) | widget clamp/tier maths, dialog a11y (roles, focus trap, Esc, focus return), confirm dialog, form errors, radiogroup/switch semantics, store persistence & demo isolation, validation leaves state untouched |

Also checked by hand in a real browser (dev + production build): widget drag, resize (persisted), S/M/L, expand to workspace, creating/completing an activity (and the reminder toast firing), creating a financial goal and recording `0.1` (stored as `10` minor units), chain calendar, empty states, dark theme, and a 375px mobile layout with no horizontal overflow.

## Known limitations (read this)

1. **Cloud sync is built but has not been exercised end-to-end with a real sign-in.** The sync engine, row mapping, merge and the Supabase adapter are tested against the real migrations on an in-process Postgres with RLS on (`tests/sync-db.test.ts`), and the migrations were applied to a real Supabase project. What has NOT been run: an actual browser sign-in, sign-up email confirmation, and a sync round-trip against the hosted project. Treat the first real sign-in as the acceptance test.
2. **Sync is client-side, last-writer by row.** Each device keeps a full copy, and the sync runs a three-way merge (see "Cloud sync" above). There are no server routes, so the database does not re-run the business rules on synced rows: it enforces its constraints, triggers and RLS (deadline/correction guard, append-only ledgers, one completion per occurrence, one pin), but not, for example, "withdrawal can't exceed the balance" on a direct insert (the browser enforces that, and the atomic `record_transaction()` function exists for a future server path). There is no realtime push: other devices pick changes up within about a minute, on focus, or via Sync now.
3. **Account deletion removes the data, not the sign-in.** "Delete all my data" erases the account's rows in the cloud and this device. Removing the Supabase auth user itself needs the service-role key on a server route, which this app deliberately does not hold.
4. **Reminder delivery state and this browser's notification opt-in are per device** and are not synced.
5. **Push has not been run against a real Firebase project.** The selection logic (what is due, ordering, wording, once-only claims, token ownership, lock-down) is tested on the real migrations and with fakes for Firebase; actual delivery to a phone/browser needs your Firebase keys and an HTTPS deployment, and is unverified. Delivery is at-most-once, so a send that fails after being claimed is not retried. Digests and the day-at-risk warning only reflect what has synced to the account.
6. **Local Mode data lives in one browser profile.** Clearing site data deletes it. Use Settings → Export. Corrupt storage is preserved under a `…:corrupt:<time>` key rather than discarded.
7. **In-app reminder toasts** only fire while the app is open; closed-app delivery is the push section above, once configured.
8. **Offline**: the service worker caches the shell and static assets (production builds only); user data is local so it works offline. Not tested on a deployed origin.
9. **Browser-driven E2E** (Playwright) is not installed; the UI was exercised manually in a browser and by jsdom tests. No automated cross-browser E2E.
10. **No native home-screen widgets.** The app is an installable PWA (icon on the home screen/desktop, standalone window, offline). On desktop Chrome/Edge the widget can also be popped out into an always-on-top Document Picture-in-Picture window (not available on phones, Safari or Firefox). A real Android/iOS home-screen widget or the Windows 11 widgets panel needs a native app; the state/services are UI-independent so a native wrapper (Capacitor/Tauri) could load the same app later. Installing and the pop-out were checked for manifest/icons and compile only, not clicked through in a visible window.
11. No import (export is JSON only); no profile image; "Optional image or icon" for financial goals stores an icon name but has no picker UI.
12. Screen-reader/keyboard support is built in (dialog focus trap, labelled controls, non-colour status icons, keyboard-movable widget) but has not been audited with assistive technology.
13. Inter loads from Google Fonts; falls back to system fonts offline.

## Remaining work (suggested order)

1. Run the first real sign-in against the hosted project (see "Cloud sync" → acceptance checklist), then optionally: server routes that re-run the services (so the server enforces every rule), Supabase Realtime for instant cross-device updates, and an admin route to delete the auth user.
2. Playwright E2E for the widget/forms, and an axe pass.
3. Native desktop wrapper for an always-on-top widget.
