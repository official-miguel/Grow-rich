"use client";

import { useMemo } from "react";
import { useAppState, useNowMs } from "@/lib/store/store";
import { formatDate, formatTime, localDateOf, localTimeOf, zonedParts } from "@/lib/dates";
import { formatMoney } from "@/lib/currency";
import type { AppState } from "@/types";

/** Read-only view of app state plus formatters bound to the user's preferences. */
export function useApp() {
  const state = useAppState();
  const nowMs = useNowMs();
  return useMemo(() => {
    if (!state) return null;
    const tz = state.profile.timezone;
    const today = localDateOf(nowMs, tz);
    const p = zonedParts(nowMs, tz);
    return {
      state: state as AppState,
      nowMs,
      tz,
      today,
      hour: p.hour,
      fmtDate: (d: string, o?: { weekday?: boolean; year?: boolean }) => formatDate(d, state.profile.dateFormat, o),
      fmtTime: (t: string) => formatTime(t, state.profile.timeFormat),
      fmtStamp: (isoStr: string) => {
        const ms = Date.parse(isoStr);
        return `${formatDate(localDateOf(ms, tz), state.profile.dateFormat)} ${formatTime(localTimeOf(ms, tz), state.profile.timeFormat)}`;
      },
      fmtMoney: (minor: number, currency: string) => formatMoney(minor, currency),
    };
  }, [state, nowMs]);
}

export type AppView = NonNullable<ReturnType<typeof useApp>>;
