import { z } from "zod";
import { CURRENCIES } from "@/lib/currency";
import { isValidLocalDate, isValidLocalTime, isValidTimezone, minutesBetween } from "@/lib/dates";

const date = z.string().refine(isValidLocalDate, "Enter a valid date");
const time = z.string().refine(isValidLocalTime, "Enter a valid time");
export const prioritySchema = z.enum(["critical", "high", "medium", "low"]);

export const recurrenceSchema = z
  .object({
    freq: z.enum(["none", "daily", "weekly", "monthly"]),
    interval: z.number().int().min(1, "Interval must be at least 1").max(365),
    weekdays: z.array(z.number().int().min(0).max(6)).max(7),
    until: date.nullable(),
  })
  .strict();

const activityFields = {
  title: z.string().trim().min(1, "Give the activity a title").max(120, "Keep the title under 120 characters"),
  description: z.string().trim().max(2000).default(""),
  startTime: time,
  endTime: time.nullable(),
  location: z.string().trim().max(120).default(""),
  priority: prioritySchema,
  required: z.boolean(),
  goalId: z.string().uuid().nullable(),
  reminderMinutes: z.number().int().min(0).max(7 * 24 * 60).nullable(),
};

export const activityInputSchema = z
  .object({ ...activityFields, startDate: date, recurrence: recurrenceSchema })
  .superRefine((v, ctx) => {
    if (v.endTime && minutesBetween(v.startTime, v.endTime) <= 0) {
      ctx.addIssue({ code: "custom", path: ["endTime"], message: "End time must be after the start time" });
    }
    if (v.recurrence.until && v.recurrence.until < v.startDate) {
      ctx.addIssue({ code: "custom", path: ["recurrence", "until"], message: "End date must be on or after the start date" });
    }
    if (v.recurrence.freq === "weekly" && v.recurrence.weekdays.length === 0) {
      // allowed: falls back to the start weekday
    }
  });
export type ActivityInput = z.infer<typeof activityInputSchema>;

export const activityPatchSchema = z
  .object({
    ...activityFields,
    recurrence: recurrenceSchema.optional(),
  })
  .partial()
  .superRefine((v, ctx) => {
    if (v.startTime && v.endTime && minutesBetween(v.startTime, v.endTime) <= 0) {
      ctx.addIssue({ code: "custom", path: ["endTime"], message: "End time must be after the start time" });
    }
  });
export type ActivityPatch = z.infer<typeof activityPatchSchema>;

export const rescheduleSchema = z
  .object({ date, startTime: time, endTime: time.nullable(), reason: z.string().trim().max(300).optional() })
  .superRefine((v, ctx) => {
    if (v.endTime && minutesBetween(v.startTime, v.endTime) <= 0) {
      ctx.addIssue({ code: "custom", path: ["endTime"], message: "End time must be after the start time" });
    }
  });
export type RescheduleInput = z.infer<typeof rescheduleSchema>;

const supportedCurrency = z.string().refine((c) => c in CURRENCIES, "Unsupported currency");

export const financialGoalSchema = z.object({
  title: z.string().trim().min(1, "Name your goal").max(120),
  description: z.string().trim().max(2000).default(""),
  targetMinor: z.number().int().positive("Target must be greater than zero").max(Number.MAX_SAFE_INTEGER),
  currency: supportedCurrency,
  deadline: date.nullable(),
  priority: prioritySchema,
  category: z.string().trim().max(60).default("General"),
  icon: z.string().trim().max(32).default("target"),
});
export type FinancialGoalInput = z.infer<typeof financialGoalSchema>;

export const transactionSchema = z.object({
  goalId: z.string().uuid(),
  type: z.enum(["contribution", "withdrawal", "adjustment"]),
  amountMinor: z.number().int(),
  date,
  description: z.string().trim().max(300).default(""),
  idempotencyKey: z.string().min(8).max(100).nullable().default(null),
});
export type TransactionInput = z.infer<typeof transactionSchema>;

export const personalGoalSchema = z
  .object({
    title: z.string().trim().min(1, "Name your goal").max(120),
    description: z.string().trim().max(2000).default(""),
    category: z.string().trim().max(60).default("General"),
    priority: prioritySchema,
    deadline: date.nullable(),
    measurement: z.enum(["milestone", "quantity", "duration", "completion"]),
    targetValue: z.number().int().positive().max(1_000_000).optional(),
    unit: z.string().trim().max(24).optional(),
    milestones: z.array(z.string().trim().min(1).max(120)).max(50).default([]),
    icon: z.string().trim().max(32).default("target"),
  })
  .superRefine((v, ctx) => {
    if ((v.measurement === "quantity" || v.measurement === "duration") && !v.targetValue) {
      ctx.addIssue({ code: "custom", path: ["targetValue"], message: v.measurement === "duration" ? "Set a target in minutes" : "Set a target amount" });
    }
    if (v.measurement === "quantity" && !v.unit) {
      ctx.addIssue({ code: "custom", path: ["unit"], message: "Name the unit (e.g. books, pages)" });
    }
    if (v.measurement === "milestone" && v.milestones.length === 0) {
      ctx.addIssue({ code: "custom", path: ["milestones"], message: "Add at least one milestone" });
    }
  });
export type PersonalGoalInput = z.infer<typeof personalGoalSchema>;

export const profileSchema = z.object({
  displayName: z.string().trim().max(60),
  email: z.string().trim().email("Enter a valid email").or(z.literal("")),
  timezone: z.string().refine(isValidTimezone, "Unknown timezone"),
  currency: supportedCurrency,
});
