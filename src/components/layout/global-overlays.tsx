"use client";

import { ActivityDetail } from "@/components/activities/activity-detail";
import { ActivityForm } from "@/components/activities/activity-form";
import { ChainCalendar, StreakStats } from "@/components/consistency/chain-calendar";
import { FinancialGoalDetail } from "@/components/goals/financial-detail";
import { FinancialGoalForm, TransactionForm } from "@/components/goals/financial-forms";
import { PersonalGoalDetail, PersonalGoalForm, ProgressForm } from "@/components/goals/personal-goals";
import { Overlay } from "@/components/ui/overlay";
import { useApp } from "@/hooks/use-app";
import { useUI } from "./ui-context";

/** One mount point for every dialog/drawer, shared by the widget and the full workspace. */
export function GlobalOverlays() {
  const app = useApp();
  const { ui, close } = useUI();
  if (!app) return null;
  return (
    <>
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
