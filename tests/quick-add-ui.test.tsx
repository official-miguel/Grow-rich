// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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
