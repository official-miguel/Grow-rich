import { describe, expect, it } from "vitest";
// @ts-expect-error plain JS config file
import config from "../next.config.mjs";

describe("security headers", () => {
  it("lets this site ask for the microphone (voice entry) but keeps camera and location off", async () => {
    const rules = await config.headers();
    const all = rules.find((r: { source: string }) => r.source === "/(.*)").headers as Array<{ key: string; value: string }>;
    const policy = all.find((h) => h.key === "Permissions-Policy")!.value;
    // microphone=() would make every browser refuse silently, with no permission prompt
    expect(policy).toContain("microphone=(self)");
    expect(policy).not.toContain("microphone=()");
    expect(policy).toContain("camera=()");
    expect(policy).toContain("geolocation=()");
  });

  it("keeps the other protections", async () => {
    const rules = await config.headers();
    const keys = (rules[0].headers as Array<{ key: string }>).map((h) => h.key);
    expect(keys).toEqual(expect.arrayContaining(["X-Content-Type-Options", "X-Frame-Options", "Referrer-Policy"]));
  });
});
