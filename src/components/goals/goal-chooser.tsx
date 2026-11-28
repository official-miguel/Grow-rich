"use client";

import { ChevronRight, Target, Wallet } from "lucide-react";
import { useUI } from "@/components/layout/ui-context";
import { Overlay } from "@/components/ui/overlay";

/** "What kind of goal?": two plain choices, each said in a sentence. */
export function GoalChooser() {
  const { ui, close, openFinancialForm, openPersonalForm } = useUI();
  const pick = (kind: "money" | "personal") => {
    close("goalChooser");
    if (kind === "money") openFinancialForm();
    else openPersonalForm();
  };
  const options = [
    { kind: "money" as const, icon: Wallet, tint: "#1C7F1C", title: "Money goal", text: "Save toward an amount, like an emergency fund or a laptop. You record what you save and see what is left." },
    { kind: "personal" as const, icon: Target, tint: "#7C5CFF", title: "Personal goal", text: "Work toward something that is not money: finish a course, read 12 books, study 50 hours, or just get it done." },
  ];
  return (
    <Overlay open={ui.goalChooser} onClose={() => close("goalChooser")} title="What kind of goal?" description="You can add the other kind any time." size="sm">
      <div className="space-y-3">
        {options.map((o) => (
          <button
            key={o.kind}
            type="button"
            onClick={() => pick(o.kind)}
            className="flex w-full items-center gap-4 rounded-3xl border border-line bg-bg p-4 text-left transition-colors hover:border-fg/40"
          >
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full" style={{ background: `${o.tint}1F`, color: o.tint }}>
              <o.icon className="h-6 w-6" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[17px] font-bold tracking-tight">{o.title}</span>
              <span className="mt-0.5 block text-body text-muted">{o.text}</span>
            </span>
            <ChevronRight className="h-5 w-5 shrink-0 text-muted" aria-hidden />
          </button>
        ))}
      </div>
    </Overlay>
  );
}
