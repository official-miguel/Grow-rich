"use client";

import { Check, Plus } from "lucide-react";
import { useState } from "react";
import { useToast } from "@/components/ui/toast";
import { parseQuickAdd } from "@/features/activities/quick-add";
import { STARTER_PACKS, type StarterPack } from "@/features/activities/packs";
import { useActions } from "@/hooks/use-actions";
import type { AppView } from "@/hooks/use-app";
import { localTimeOf } from "@/lib/dates";

/** One tap adds a whole routine. Everything in a pack is optional, so it never breaks the chain. */
export function StarterPacks({ app }: { app: AppView }) {
  const actions = useActions();
  const toast = useToast();
  const [added, setAdded] = useState<string[]>([]);

  function add(pack: StarterPack) {
    const prof = app.state.profile;
    const ctx = { today: app.today, nowTime: localTimeOf(app.nowMs, app.tz), defaultReminder: prof.reminders.enabled ? prof.reminders.defaultMinutes : null };
    let n = 0;
    for (const line of pack.lines) {
      const { input } = parseQuickAdd(line, ctx);
      if (input && actions.createActivity(input).ok) n++;
    }
    if (n === 0) {
      toast.error("Could not add that routine. Try again in a moment.");
      return;
    }
    setAdded((a) => [...a, pack.id]);
    toast.success(`Added ${pack.title}. It is optional, so it will not affect your chain.`);
  }

  return (
    <div className="w-full">
      <p className="mb-2 text-label font-medium text-muted">Start with a routine, one tap:</p>
      <ul className="grid gap-2 sm:grid-cols-2">
        {STARTER_PACKS.map((p) => {
          const done = added.includes(p.id);
          return (
            <li key={p.id}>
              <button
                type="button"
                disabled={done}
                onClick={() => add(p)}
                className="flex w-full items-center gap-3 rounded-xl border border-line bg-bg px-3 py-2.5 text-left transition-colors enabled:hover:border-accent disabled:opacity-60"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent/10 text-accent-ink">{done ? <Check className="h-4 w-4" aria-hidden /> : <Plus className="h-4 w-4" aria-hidden />}</span>
                <span className="min-w-0">
                  <span className="block text-body font-medium">{p.title}</span>
                  <span className="block truncate text-label text-muted">{p.blurb}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
