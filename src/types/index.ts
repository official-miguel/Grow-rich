import type { LocalDate, LocalTime, DateFormatPref, TimeFormatPref } from "@/lib/dates";

export type Priority = "critical" | "high" | "medium" | "low";

export type RecurrenceFreq = "none" | "daily" | "weekly" | "monthly";
export interface Recurrence {
  freq: RecurrenceFreq;
  /** Every N days/weeks/months. */
  interval: number;
  /** Weekly only: 0=Sun … 6=Sat. Empty means "same weekday as start". */
  weekdays: number[];
  /** Inclusive last local date, or null for open-ended (bounded by the generation horizon). */
  until: LocalDate | null;
}

export interface ActivitySeries {
  id: string;
  title: string;
  description: string;
  startDate: LocalDate;
  startTime: LocalTime;
  /** null = no explicit end; deadline policy applies (end of local day). */
  endTime: LocalTime | null;
  location: string;
  priority: Priority;
  required: boolean;
  recurrence: Recurrence;
  goalId: string | null;
  reminderMinutes: number | null;
  timezone: string;
  createdAt: string;
  updatedAt: string;
}

export type OccurrenceState = "scheduled" | "completed" | "cancelled" | "rescheduled";

/** A concrete dated instance. Fields are SNAPSHOTS so later series edits never rewrite history. */
export interface Occurrence {
  id: string;
  seriesId: string;
  /** The recurrence slot this occurrence was generated for (null for rescheduled copies). */
  sourceDate: LocalDate | null;
  date: LocalDate;
  startTime: LocalTime;
  endTime: LocalTime | null;
  title: string;
  description: string;
  location: string;
  priority: Priority;
  required: boolean;
  goalId: string | null;
  reminderMinutes: number | null;
  timezone: string;
  state: OccurrenceState;
  rescheduledFromId: string | null;
  rescheduledToId: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export type CompletionMethod = "manual" | "widget" | "correction";
export interface Completion {
  id: string;
  occurrenceId: string;
  completedAt: string; // ISO
  method: CompletionMethod;
  note: string | null;
  /** True when the completion happened after the deadline and was recorded as an audited correction. */
  isCorrection: boolean;
  idempotencyKey: string | null;
}

export type DisplayStatus = "upcoming" | "in_progress" | "completed" | "missed" | "rescheduled" | "cancelled";

// ---------- Goals ----------

export type GoalKind = "financial" | "personal";
export type GoalStatus = "active" | "paused" | "completed" | "archived";
export type MeasurementType = "milestone" | "quantity" | "duration" | "completion";

export interface GoalMilestone {
  id: string;
  title: string;
  doneAt: string | null;
  position: number;
}

export interface GoalEvent {
  id: string;
  at: string;
  type: "created" | "completed" | "reopened" | "paused" | "resumed" | "archived" | "pinned" | "unpinned";
  note?: string;
  netMinor?: number;
}

export interface Goal {
  id: string;
  kind: GoalKind;
  title: string;
  description: string;
  category: string;
  priority: Priority;
  deadline: LocalDate | null;
  status: GoalStatus;
  icon: string;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  lastSelectedAt: string | null;
  events: GoalEvent[];
  // financial
  currency?: string;
  targetMinor?: number;
  pinned?: boolean;
  // personal
  measurement?: MeasurementType;
  /** quantity: units; duration: minutes; completion: 1 */
  targetValue?: number;
  unit?: string;
  milestones?: GoalMilestone[];
}

export type TxType = "contribution" | "withdrawal" | "adjustment";
export interface FinancialTransaction {
  id: string;
  goalId: string;
  type: TxType;
  /** contribution/withdrawal: positive. adjustment: signed. Integer minor units. */
  amountMinor: number;
  date: LocalDate;
  description: string;
  createdAt: string;
  /** Set on a reversing adjustment: points at the transaction it cancels. */
  reversesId: string | null;
  idempotencyKey: string | null;
}

export interface ProgressEntry {
  id: string;
  goalId: string;
  delta: number;
  date: LocalDate;
  note: string;
  occurrenceId: string | null;
  createdAt: string;
  reversesId: string | null;
  idempotencyKey: string | null;
}

// ---------- Consistency ----------

export type DayStatus = "green" | "red" | "pending" | "neutral" | "future";

export interface DayItem {
  occurrenceId: string;
  title: string;
  startTime: LocalTime;
  endTime: LocalTime | null;
  outcome: "completed" | "missed" | "pending" | "corrected";
}

export interface DayEvaluation {
  date: LocalDate;
  status: DayStatus;
  requiredTotal: number;
  completed: number;
  missed: number;
  pending: number;
  items: DayItem[];
  /** Human-readable explanation of the result. */
  reasons: string[];
  engineVersion: number;
}

export interface DailySnapshot extends DayEvaluation {
  evaluatedAt: string;
  revision: number;
}

export interface AuditLog {
  id: string;
  at: string;
  action: string;
  entity: string;
  entityId: string;
  detail: Record<string, unknown>;
}

// ---------- Rest days ----------

export type RestReason = "rest" | "sick" | "travel" | "other";
/** A day declared in advance as not counting toward the chain. See features/rest-days/rest.ts. */
export interface RestDay {
  date: LocalDate;
  reason: RestReason;
  note: string;
  createdAt: string;
}

// ---------- Profile / state ----------

export interface Profile {
  displayName: string;
  email: string;
  timezone: string;
  currency: string;
  weekStart: 0 | 1 | 6;
  dateFormat: DateFormatPref;
  timeFormat: TimeFormatPref;
  theme: "light" | "dark" | "system";
  defaultWidgetSize: WidgetSize;
  startInWidgetMode: boolean;
  showWidgetInWorkspace: boolean;
  reminders: { enabled: boolean; defaultMinutes: number; browser: boolean };
  /** One push notification each morning and evening listing every active goal, most serious first. Local times. */
  goalDigest: { enabled: boolean; morning: LocalTime; evening: LocalTime };
  /** One push in the evening, only while required activities are still open today, so the day can still be saved. */
  dayRisk: { enabled: boolean; at: LocalTime };
  /** Days declared as rest days (synced with the profile preferences). */
  restDays: RestDay[];
}

export type WidgetSize = "small" | "medium" | "large";

export interface AppState {
  schemaVersion: number;
  profile: Profile;
  series: ActivitySeries[];
  occurrences: Occurrence[];
  completions: Completion[];
  goals: Goal[];
  transactions: FinancialTransaction[];
  progress: ProgressEntry[];
  /** Latest snapshot per date (history of revisions lives in auditLogs). */
  daily: Record<LocalDate, DailySnapshot>;
  auditLogs: AuditLog[];
  /** Reminder keys already delivered, so each fires once. */
  firedReminders: string[];
  isDemo: boolean;
}
