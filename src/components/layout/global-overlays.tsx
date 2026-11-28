"use client";

import { useEffect } from "react";
import { ActivityDetail } from "@/components/activities/activity-detail";
import { ActivityForm } from "@/components/activities/activity-form";
import { QuickAdd } from "@/components/activities/quick-add";
import { ChainCalendar, StreakStats } from "@/components/consistency/chain-calendar";
import { RestDayDialog } from "@/components/consistency/rest-day-dialog";
import { FinancialGoalDetail } from "@/components/goals/financial-detail";
import { GoalChooser } from "@/components/goals/goal-chooser";
import { FinancialGoalForm, TransactionForm } from "@/components/goals/financial-forms";
import { PersonalGoalDetail, PersonalGoalForm, ProgressForm } from "@/components/goals/personal-goals";
import { Overlay } from "@/components/ui/overlay";
import { useApp } from "@/hooks/use-app";
import { useUI } from "./ui-context";

/** One mount point for every dialog/drawer, shared by the widget and the full workspace. */
export function GlobalOverlays() {
  const app = useApp();
  const { ui, close, openQuickAdd } = useUI();

  // Press N anywhere (not while typing, not over another dialog) to add something at once.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "n" || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      e.preventDefault();
      openQuickAdd();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openQuickAdd]);

  if (!app) return null;
  return (
    <>
      <Overlay open={ui.quickAdd} onClose={() => close("quickAdd")} title="Quick add" description="One line is enough. Press Enter to add." size="sm">
        {ui.quickAdd && <QuickAdd app={app} onAdded={() => close("quickAdd")} />}
      </Overlay>
      <RestDayDialog app={app} />
      <GoalChooser />
      <ActivityDetail app={app} />
      <ActivityForm app={app} />
      <FinancialGoalDetail app={app} />
      <FinancialGoalForm app={app} />
      <TransactionForm app={app} />
      <PersonalGoalDetail app={app} />
      <PersonalGoalForm app={app} />
      <ProgressForm app={app} />
      <Overlay open={ui.chainOpen} onClose={() => close("chainOpen")} title="My Chain" description="One missed required activity makes the whole day red." size="lg">
        {ui.chainOpen && (
          <div className="space-y-4">
            <StreakStats app={app} />
            <ChainCalendar app={app} initialDate={ui.chainDate} />
          </div>
        )}
      </Overlay>
    </>
  );
}
