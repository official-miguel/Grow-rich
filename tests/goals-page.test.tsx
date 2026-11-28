// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

afterEach(cleanup);
beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
  window.history.replaceState(null, "", "/goals");
});

async function mount() {
  const { store } = await import("@/lib/store/store");
  const { default: GoalsPage } = await import("@/app/(workspace)/goals/page");
  const { UIProvider } = await import("@/components/layout/ui-context");
  const { ToastProvider } = await import("@/components/ui/toast");
  const { GlobalOverlays } = await import("@/components/layout/global-overlays");
  store.init();
  store.switchWorkspace("demo"); // the labelled sample workspace: three money goals and three personal goals
  render(
    <ToastProvider>
      <UIProvider>
        <GoalsPage />
        <GlobalOverlays />
      </UIProvider>
    </ToastProvider>,
  );
}

describe("one Goals page for both kinds", () => {
  it("shows money and personal goals together, each in its own labelled group", async () => {
    await mount();
    const money = await screen.findByRole("region", { name: "Money goals" });
    const personal = screen.getByRole("region", { name: "Personal goals" });
    expect(within(money).getByText("Emergency fund")).toBeTruthy();
    expect(within(personal).queryByText("Emergency fund")).toBeNull();
    expect(within(personal).getAllByLabelText("Personal goal").length).toBeGreaterThan(0);
    expect(within(money).getAllByLabelText("Money goal").length).toBeGreaterThan(0);
  });

  it("the type switch narrows to one kind, and the status switch follows", async () => {
    await mount();
    await screen.findByRole("region", { name: "Money goals" });
    fireEvent.click(screen.getByRole("radio", { name: /^Money \(/ }));
    expect(screen.queryByRole("region", { name: "Personal goals" })).toBeNull();
    expect(screen.getByRole("region", { name: "Money goals" })).toBeTruthy();
    expect(window.location.search).toBe("?type=money"); // shareable, and the old Money URL lands here
    fireEvent.click(screen.getByRole("radio", { name: /^Personal \(/ }));
    expect(screen.queryByRole("region", { name: "Money goals" })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Completed" }));
    expect(screen.getByText(/No completed personal goals/)).toBeTruthy();
  });

  it("opens straight on one kind from the old links (?type=)", async () => {
    window.history.replaceState(null, "", "/goals?type=personal");
    await mount();
    await screen.findByRole("region", { name: "Personal goals" });
    expect(screen.queryByRole("region", { name: "Money goals" })).toBeNull();
  });

  it("'New goal' asks what kind, in plain words, then opens that form", async () => {
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: /New goal/ }));
    expect(await screen.findByRole("dialog", { name: "What kind of goal?" })).toBeTruthy();
    expect(screen.getByText("Money goal")).toBeTruthy();
    expect(screen.getByText("Personal goal")).toBeTruthy();
    fireEvent.click(screen.getByText("Personal goal"));
    expect(await screen.findByRole("dialog", { name: /goal/i })).toBeTruthy();
  });
});
