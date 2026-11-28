// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

afterEach(cleanup);
beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
});

async function mount() {
  const { store } = await import("@/lib/store/store");
  const { QuickAdd } = await import("@/components/activities/quick-add");
  const { ToastProvider } = await import("@/components/ui/toast");
  const { useApp } = await import("@/hooks/use-app");
  store.init();
  // The store persists with a short delay, so a previous test's write can land after localStorage.clear(): count relative to the start.
  const baseline = store.getState()!.series.length;
  function Host() {
    const app = useApp();
    return app ? <QuickAdd app={app} /> : null;
  }
  render(
    <ToastProvider>
      <Host />
    </ToastProvider>,
  );
  return { store, baseline };
}

describe("voice entry", () => {
  type Handlers = { onresult?: (e: unknown) => void; onerror?: (e: { error: string }) => void; onend?: () => void };
  let live: Handlers | null = null;
  class FakeRecognition {
    lang = "";
    continuous = false;
    interimResults = false;
    maxAlternatives = 1;
    onresult: Handlers["onresult"] = undefined;
    onerror: Handlers["onerror"] = undefined;
    onend: Handlers["onend"] = undefined;
    start() {
      live = this;
    }
    stop() {
      this.onend?.();
    }
    abort() {}
  }
  const heard = (transcript: string, isFinal: boolean) => ({ results: [Object.assign([{ transcript }], { isFinal })] });

  it("has no mic button when the browser cannot recognise speech", async () => {
    await mount();
    expect(screen.queryByRole("button", { name: /Speak your activity/ })).toBeNull();
  });

  it("fills the box with the cleaned-up transcript, shows what it understood, and adds on confirm", async () => {
    (window as unknown as { webkitSpeechRecognition: unknown }).webkitSpeechRecognition = FakeRecognition;
    try {
      const { store, baseline } = await mount();
      const box = screen.getByLabelText("Quick add") as HTMLInputElement;
      fireEvent.click(await screen.findByRole("button", { name: /Speak your activity/ }));
      expect(screen.getByRole("button", { name: /Stop listening/ })).toBeTruthy();
      act(() => live!.onresult!(heard("gym tomorrow at six thirty p.m. every monday", false)));
      expect(box.value).toBe("Gym tomorrow at 6:30pm every monday"); // live while speaking
      act(() => live!.onresult!(heard("gym tomorrow at six thirty p.m. every monday", true)));
      expect(screen.queryByText(/Heard you/)).toBeNull(); // still listening: a pause is not the end
      fireEvent.click(screen.getByRole("button", { name: /Stop listening/ }));
      expect(screen.getByText("Tomorrow")).toBeTruthy();
      expect(screen.getByText("18:30")).toBeTruthy();
      expect(screen.getByText(/Heard you/)).toBeTruthy();
      expect(store.getState()!.series).toHaveLength(baseline); // speaking alone never adds anything
      fireEvent.submit(box.closest("form")!);
      const s = store.getState()!.series;
      expect(s).toHaveLength(baseline + 1);
      expect(s[baseline]).toMatchObject({ title: "Gym", startTime: "18:30" });
      expect(s[baseline].recurrence).toMatchObject({ freq: "weekly", weekdays: [1] });
    } finally {
      delete (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition;
    }
  });

  it("explains a blocked microphone in plain words", async () => {
    (window as unknown as { webkitSpeechRecognition: unknown }).webkitSpeechRecognition = FakeRecognition;
    try {
      await mount();
      fireEvent.click(await screen.findByRole("button", { name: /Speak your activity/ }));
      act(() => live!.onerror!({ error: "not-allowed" }));
      expect(screen.getAllByRole("alert").some((a) => /microphone access is off for this site/i.test(a.textContent ?? ""))).toBe(true);
    } finally {
      delete (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition;
    }
  });
});

describe("rest days from quick add", () => {
  it("'rest day tomorrow' shows what it will do and declares a rest day, not an activity", async () => {
    const { store, baseline } = await mount();
    const box = screen.getByLabelText("Quick add") as HTMLInputElement;
    fireEvent.change(box, { target: { value: "rest day tomorrow" } });
    expect(screen.getByText("Rest day")).toBeTruthy();
    expect(screen.getByText("Tomorrow")).toBeTruthy();
    fireEvent.submit(box.closest("form")!);
    const s = store.getState()!;
    expect(s.series).toHaveLength(baseline); // no activity was created
    expect(s.profile.restDays).toHaveLength(1);
    expect(s.profile.restDays[0].reason).toBe("rest");
    expect(box.value).toBe("");
  });

  it("explains why when it cannot be done, and keeps the line", async () => {
    const { store } = await mount();
    const box = screen.getByLabelText("Quick add") as HTMLInputElement;
    const before = store.getState()!.profile.restDays.filter((r) => r.date.startsWith("2099-01")).length;
    for (const d of ["2099-01-10", "2099-01-11", "2099-01-12"]) {
      fireEvent.change(box, { target: { value: `rest day ${d}` } });
      fireEvent.submit(box.closest("form")!);
    }
    expect(store.getState()!.profile.restDays.filter((r) => r.date.startsWith("2099-01"))).toHaveLength(2); // two a month in total (whatever was already there), the third is refused
    expect(before).toBeLessThanOrEqual(2);
    expect(box.value).toBe("rest day 2099-01-12");
    expect(screen.getAllByRole("alert").some((a) => /used your 2 rest days/i.test(a.textContent ?? ""))).toBe(true);
  });
});

describe("press N to add", () => {
  it("opens quick add from anywhere, but not while typing or over another dialog", async () => {
    const { store } = await import("@/lib/store/store");
    const { GlobalOverlays } = await import("@/components/layout/global-overlays");
    const { UIProvider } = await import("@/components/layout/ui-context");
    const { ToastProvider } = await import("@/components/ui/toast");
    store.init();
    render(
      <ToastProvider>
        <UIProvider>
          <input aria-label="elsewhere" />
          <GlobalOverlays />
        </UIProvider>
      </ToastProvider>,
    );
    const field = screen.getByLabelText("elsewhere");
    fireEvent.keyDown(field, { key: "n" });
    expect(screen.queryByRole("dialog")).toBeNull(); // typing an n in a field is just typing
    fireEvent.keyDown(document.body, { key: "n", ctrlKey: true });
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.keyDown(document.body, { key: "n" });
    expect(await screen.findByRole("dialog", { name: /Quick add/ })).toBeTruthy();
  });
});

describe("quick add bar", () => {
  it("shows what it understood before adding, then creates the activity on Enter and clears itself", async () => {
    const { store, baseline } = await mount();
    const box = screen.getByLabelText("Quick add") as HTMLInputElement;
    fireEvent.change(box, { target: { value: "Gym tomorrow 6-7pm every mon wed !high" } });
    expect(screen.getByText("Tomorrow")).toBeTruthy();
    expect(screen.getByText("Every Mon Wed")).toBeTruthy();
    expect(screen.getByText("High")).toBeTruthy();
    fireEvent.submit(box.closest("form")!);
    const s = store.getState()!;
    expect(s.series).toHaveLength(baseline + 1);
    expect(s.series[baseline]).toMatchObject({ title: "Gym", startTime: "18:00", endTime: "19:00", priority: "high", required: true });
    expect(s.series[baseline].recurrence).toMatchObject({ freq: "weekly", weekdays: [1, 3] });
    expect(box.value).toBe("");
  });

  it("does nothing without a title, and keeps the text when the service refuses it", async () => {
    const { store, baseline } = await mount();
    const box = screen.getByLabelText("Quick add") as HTMLInputElement;
    fireEvent.change(box, { target: { value: "tomorrow 6pm" } });
    fireEvent.submit(box.closest("form")!);
    expect(store.getState()!.series).toHaveLength(baseline);
    expect(screen.getByText(/Add a title/)).toBeTruthy();
    // the date is in the past: the same rule as the full form applies and the line is kept for fixing
    fireEvent.change(box, { target: { value: "Old thing 2020-01-01" } });
    fireEvent.submit(box.closest("form")!);
    expect(store.getState()!.series).toHaveLength(baseline);
    expect(box.value).toBe("Old thing 2020-01-01");
    expect(screen.getAllByRole("alert").some((a) => /past/i.test(a.textContent ?? ""))).toBe(true); // inline message and toast
  });

  it("offers earlier activities to repeat, and re-adds one with its time and length", async () => {
    const { store, baseline } = await mount();
    const box = screen.getByLabelText("Quick add") as HTMLInputElement;
    fireEvent.change(box, { target: { value: "Stretching 7:30am-8am daily !low" } });
    fireEvent.submit(box.closest("form")!);
    expect(store.getState()!.series).toHaveLength(baseline + 1);
    fireEvent.change(box, { target: { value: "stre" } });
    fireEvent.click(screen.getByRole("button", { name: /Stretching/ }));
    fireEvent.change(box, { target: { value: "Stretching 2099-01-05" } });
    fireEvent.submit(box.closest("form")!);
    const all = store.getState()!.series;
    expect(all).toHaveLength(baseline + 2);
    expect(all[baseline + 1]).toMatchObject({ title: "Stretching", startDate: "2099-01-05", startTime: "07:30", endTime: "08:00", priority: "low" });
  });
});
