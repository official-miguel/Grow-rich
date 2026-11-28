"use client";

import { useMemo } from "react";
import { store } from "@/lib/store/store";
import { useToast } from "@/components/ui/toast";
import type { Result } from "@/lib/services/common";
import * as activities from "@/lib/services/activity-service";
import * as financial from "@/lib/services/financial-service";
import * as personal from "@/lib/services/goal-service";
import * as rest from "@/lib/services/rest-service";
import type { ActivityInput, ActivityPatch, FinancialGoalInput, PersonalGoalInput, RescheduleInput } from "@/lib/validation/schemas";
import type { CompletionMethod, GoalStatus, RestReason } from "@/types";

/**
 * UI-facing actions: run a service through the store and surface errors as toasts.
 * Business rules are NOT implemented here; they live in lib/services.
 */
export function useActions() {
  const toast = useToast();
  return useMemo(() => {
    function report<T extends Result<object>>(r: T, okMsg?: string): T {
      if (!r.ok) toast.error(r.error.message);
      else if (okMsg) toast.success(okMsg);
      return r;
    }
    return {
      createActivity: (i: ActivityInput) => store.run((s, c) => activities.createActivity(s, i, c)),
      updateActivity: (id: string, scope: activities.EditScope, p: ActivityPatch) => store.run((s, c) => activities.updateActivity(s, id, scope, p, c)),
      completeActivity: (id: string, o: { method?: CompletionMethod; note?: string; asCorrection?: boolean } = {}) =>
        report(store.run((s, c) => activities.completeOccurrence(s, id, { ...o, idempotencyKey: null }, c))),
      undoCompletion: (id: string) => report(store.run((s, c) => activities.undoCompletion(s, id, c)), "Completion undone"),
      reschedule: (id: string, i: RescheduleInput) => store.run((s, c) => activities.rescheduleOccurrence(s, id, i, c)),
      cancel: (id: string, scope: activities.EditScope, reason: string) => report(store.run((s, c) => activities.cancelOccurrence(s, id, scope, reason, c))),
      ensureThrough: (d: string) => store.ensureThrough(d),

      declareRestDay: (i: { date: string; reason: RestReason; note?: string }) => store.run((s, c) => rest.declareRestDay(s, i, c)),
      cancelRestDay: (date: string) => store.run((s, c) => rest.cancelRestDay(s, date, c)),

      createFinancialGoal: (i: FinancialGoalInput) => store.run((s, c) => financial.createFinancialGoal(s, i, c)),
      updateFinancialGoal: (id: string, i: FinancialGoalInput) => store.run((s, c) => financial.updateFinancialGoal(s, id, i, c)),
      recordTransaction: (i: Parameters<typeof financial.recordTransaction>[1]) => store.run((s, c) => financial.recordTransaction(s, i, c)),
      reverseTransaction: (id: string) => report(store.run((s, c) => financial.reverseTransaction(s, id, c)), "Reversal recorded"),
      pinGoal: (id: string, pinned: boolean) => report(store.run((s, c) => financial.setPinned(s, id, pinned, c)), pinned ? "Pinned to your widget" : "Unpinned"),
      setFinancialStatus: (id: string, st: Exclude<GoalStatus, "completed">) => report(store.run((s, c) => financial.setGoalStatus(s, id, st, c))),
      touchGoal: (id: string) => store.update((s) => financial.touchGoal(s, id, { nowMs: Date.now(), uid: () => crypto.randomUUID() })),

      createPersonalGoal: (i: PersonalGoalInput) => store.run((s, c) => personal.createPersonalGoal(s, i, c)),
      updatePersonalGoal: (id: string, i: Parameters<typeof personal.updatePersonalGoal>[2]) => store.run((s, c) => personal.updatePersonalGoal(s, id, i, c)),
      addMilestone: (id: string, t: string) => report(store.run((s, c) => personal.addMilestone(s, id, t, c))),
      toggleMilestone: (id: string, m: string) => report(store.run((s, c) => personal.toggleMilestone(s, id, m, c))),
      logProgress: (id: string, i: Parameters<typeof personal.logProgress>[2]) => store.run((s, c) => personal.logProgress(s, id, i, c)),
      reverseProgress: (id: string) => report(store.run((s, c) => personal.reverseProgress(s, id, c)), "Entry reversed"),
      setPersonalStatus: (id: string, st: Exclude<GoalStatus, "completed">) => report(store.run((s, c) => personal.setPersonalGoalStatus(s, id, st, c))),
      completePersonal: (id: string) => report(store.run((s, c) => personal.completePersonalGoal(s, id, c)), "Goal marked complete"),
    };
  }, [toast]);
}
