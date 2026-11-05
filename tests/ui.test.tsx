// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { Overlay, ConfirmDialog } from "@/components/ui/overlay";
import { Segmented, Switch, Input } from "@/components/ui/form";
import { ProgressBar } from "@/components/ui/misc";
import { clampRect, tierOf, WIDGET_LIMITS } from "@/components/widget/widget";
import { WIDGET_DIMENSIONS } from "@/lib/store/store";

afterEach(cleanup);

describe("widget geometry", () => {
  it("maps height to the small / medium / large tier", () => {
    expect(tierOf(WIDGET_DIMENSIONS.small.h)).toBe("small");
    expect(tierOf(WIDGET_DIMENSIONS.medium.h)).toBe("medium");
    expect(tierOf(WIDGET_DIMENSIONS.large.h)).toBe("large");
  });
  it("clamps resizing within sensible minimum and maximum dimensions", () => {
    const tiny = clampRect(10, 10, 50, 50, 1600, 1000);
    expect(tiny.w).toBe(WIDGET_LIMITS.minW);
    expect(tiny.h).toBe(WIDGET_LIMITS.minH);
    const huge = clampRect(10, 10, 5000, 5000, 1600, 1000);
    expect(huge.w).toBe(WIDGET_LIMITS.maxW);
    expect(huge.h).toBeLessThanOrEqual(WIDGET_LIMITS.maxH);
  });
  it("keeps the widget inside the viewport when dragged or the window shrinks", () => {
    const r = clampRect(5000, 5000, 380, 470, 1024, 768);
    expect(r.x + r.w).toBeLessThanOrEqual(1024);
    expect(r.y + r.h).toBeLessThanOrEqual(768);
    const l = clampRect(-400, -400, 380, 470, 1024, 768);
    expect(l.x).toBeGreaterThanOrEqual(0);
    expect(l.y).toBeGreaterThanOrEqual(0);
    // a small phone-sized viewport still fits
    const p = clampRect(0, 0, 460, 690, 375, 600);
    expect(p.w).toBeLessThanOrEqual(375);
    expect(p.h).toBeLessThanOrEqual(600);
  });
});

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open it</button>
      <Overlay open={open} onClose={() => setOpen(false)} title="Edit thing" footer={<button>Save</button>}>
        <input aria-label="Name" />
      </Overlay>
    </>
  );
}

describe("accessible dialog", () => {
  it("exposes dialog semantics, traps Tab, closes on Escape and restores focus", async () => {
    render(<Harness />);
    const opener = screen.getByText("Open it");
    opener.focus();
    await act(async () => {
      fireEvent.click(opener);
    });
    const dialog = await screen.findByRole("dialog", { name: "Edit thing" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.contains(document.activeElement)).toBe(true);

    // Tab from the last control wraps to the first (focus never leaves the dialog).
    const save = screen.getByText("Save");
    save.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(dialog.contains(document.activeElement)).toBe(true);

    await act(async () => {
      fireEvent.keyDown(document, { key: "Escape" });
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(opener);
  });

  it("confirm dialog calls back only on confirm", async () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    render(<ConfirmDialog open onClose={onClose} onConfirm={onConfirm} title="Delete?" description="Really?" confirmLabel="Delete" destructive />);
    fireEvent.click(await screen.findByText("Cancel"));
    expect(onClose).toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Delete"));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});

describe("form controls", () => {
  it("shows a validation error accessibly", () => {
    render(<Input label="Title" error="Give the activity a title" defaultValue="" />);
    expect(screen.getByRole("alert").textContent).toBe("Give the activity a title");
    expect(screen.getByLabelText("Title").getAttribute("aria-invalid")).toBe("true");
  });
  it("segmented control is a radio group; switch exposes its state", () => {
    const onSize = vi.fn();
    const onSwitch = vi.fn();
    render(
      <>
        <Segmented label="Widget size" value="medium" onChange={onSize} options={[{ value: "small", label: "S", aria: "Small" }, { value: "medium", label: "M", aria: "Medium" }, { value: "large", label: "L", aria: "Large" }]} />
        <Switch checked={false} onChange={onSwitch} label="Required" />
      </>,
    );
    expect(screen.getByRole("radiogroup", { name: "Widget size" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Medium" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("radio", { name: "Large" }));
    expect(onSize).toHaveBeenCalledWith("large");
    const sw = screen.getByRole("switch", { name: "Required" });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(sw);
    expect(onSwitch).toHaveBeenCalledWith(true);
  });
  it("progress bars clamp and expose values", () => {
    render(<ProgressBar value={140} label="Goal" />);
    expect(screen.getByRole("progressbar", { name: "Goal" }).getAttribute("aria-valuenow")).toBe("100");
  });
});

describe("local store: persistence and demo isolation", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.resetModules();
  });

  it("persists mutations and reloads them; demo data never mixes with real data", async () => {
    const { store } = await import("@/lib/store/store");
    const { createFinancialGoal } = await import("@/lib/services/financial-service");
    store.init();
    const r = store.run((s, c) => createFinancialGoal(s, { title: "Real goal", description: "", targetMinor: 50000, currency: "KES", deadline: null, priority: "high", category: "General", icon: "target" }, c));
    expect(r.ok).toBe(true);
    store.flush();
    expect(JSON.parse(localStorage.getItem("pf:v1:local:real")!).goals).toHaveLength(1);

    store.switchWorkspace("demo");
    const demo = store.getState()!;
    expect(demo.isDemo).toBe(true);
    expect(demo.goals.some((g) => g.title === "Real goal")).toBe(false);
    expect(demo.goals.length).toBeGreaterThan(1);
    // The real workspace is untouched on disk.
    expect(JSON.parse(localStorage.getItem("pf:v1:local:real")!).goals).toHaveLength(1);

    store.switchWorkspace("real");
    expect(store.getState()!.goals.map((g) => g.title)).toEqual(["Real goal"]);
  });

  it("surfaces validation errors from the service without changing state", async () => {
    const { store } = await import("@/lib/store/store");
    const { createActivity } = await import("@/lib/services/activity-service");
    store.init();
    const before = store.getState();
    const r = store.run((s, c) => createActivity(s, { title: "", description: "", startDate: "2099-01-01", startTime: "09:00", endTime: "08:00", location: "", priority: "medium", required: true, goalId: null, reminderMinutes: null, recurrence: { freq: "none", interval: 1, weekdays: [], until: null } }, c));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.error.fields ?? {})).toEqual(expect.arrayContaining(["title", "endTime"]));
    expect(store.getState()).toBe(before);
  });

  it("erase-all removes every stored workspace", async () => {
    const { store } = await import("@/lib/store/store");
    store.init();
    store.switchWorkspace("demo");
    store.eraseAll();
    expect(Object.keys(localStorage).filter((k) => k.startsWith("pf:v1:"))).toHaveLength(0);
    expect(store.getState()!.goals).toHaveLength(0);
  });
});
