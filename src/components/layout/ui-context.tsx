"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

export interface UIState {
  activityId: string | null;
  /** Open the activity straight into its reschedule form. */
  activityMode: "reschedule" | null;
  financialGoalId: string | null;
  personalGoalId: string | null;
  chainOpen: boolean;
  quickAdd: boolean;
  /** The "More" sheet (mobile navigation). */
  more: boolean;
  /** The "What kind of goal?" chooser. */
  goalChooser: boolean;
  /** The "take a rest day" dialog, for this date. */
  restForm: { date: string } | null;
  chainDate: string | null;
  activityForm: { mode: "create" | "edit"; date?: string; occurrenceId?: string; goalId?: string } | null;
  financialForm: { goalId?: string } | null;
  personalForm: { goalId?: string } | null;
  txForm: { goalId: string; type?: "contribution" | "withdrawal" | "adjustment"; amountHint?: number } | null;
  progressForm: { goalId: string; occurrenceId?: string; suggested?: number } | null;
}

const EMPTY: UIState = {
  activityId: null,
  activityMode: null,
  financialGoalId: null,
  personalGoalId: null,
  chainOpen: false,
  quickAdd: false,
  more: false,
  goalChooser: false,
  restForm: null,
  chainDate: null,
  activityForm: null,
  financialForm: null,
  personalForm: null,
  txForm: null,
  progressForm: null,
};

interface UIApi {
  ui: UIState;
  openActivity: (id: string, mode?: "reschedule") => void;
  openFinancialGoal: (id: string) => void;
  openPersonalGoal: (id: string) => void;
  openChain: (date?: string) => void;
  openQuickAdd: () => void;
  openMore: () => void;
  openGoalChooser: () => void;
  openRestDay: (date: string) => void;
  openActivityForm: (o?: UIState["activityForm"]) => void;
  openFinancialForm: (goalId?: string) => void;
  openPersonalForm: (goalId?: string) => void;
  openTx: (goalId: string, type?: "contribution" | "withdrawal" | "adjustment") => void;
  openProgress: (goalId: string, occurrenceId?: string, suggested?: number) => void;
  close: (key: keyof UIState) => void;
}

const Ctx = createContext<UIApi | null>(null);

export function UIProvider({ children }: { children: ReactNode }) {
  const [ui, setUi] = useState<UIState>(EMPTY);
  const set = useCallback((p: Partial<UIState>) => setUi((s) => ({ ...s, ...p })), []);
  const api = useMemo<UIApi>(
    () => ({
      ui,
      openActivity: (id, mode) => set({ activityId: id, activityMode: mode ?? null }),
      openFinancialGoal: (id) => set({ financialGoalId: id }),
      openPersonalGoal: (id) => set({ personalGoalId: id }),
      openQuickAdd: () => set({ quickAdd: true }),
      openMore: () => set({ more: true }),
      openGoalChooser: () => set({ goalChooser: true }),
      openRestDay: (date) => set({ restForm: { date } }),
      openChain: (date) => set({ chainOpen: true, chainDate: date ?? null }),
      openActivityForm: (o) => set({ activityForm: o ?? { mode: "create" } }),
      openFinancialForm: (goalId) => set({ financialForm: { goalId } }),
      openPersonalForm: (goalId) => set({ personalForm: { goalId } }),
      openTx: (goalId, type) => set({ txForm: { goalId, type } }),
      openProgress: (goalId, occurrenceId, suggested) => set({ progressForm: { goalId, occurrenceId, suggested } }),
      close: (key) => set({ [key]: EMPTY[key], ...(key === "activityId" ? { activityMode: null } : {}) } as Partial<UIState>),
    }),
    [ui, set],
  );
  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useUI(): UIApi {
  const v = useContext(Ctx);
  if (!v) throw new Error("useUI must be used inside UIProvider");
  return v;
}
