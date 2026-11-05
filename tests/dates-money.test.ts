import { describe, expect, it } from "vitest";
import { addDays, addMonthsClamped, localDateOf, zonedToUtc, weekdayOf, startOfWeek } from "@/lib/dates";
import { formatMoney, parseMoney, percentOf, minorToDecimalString } from "@/lib/currency";

describe("timezone boundaries", () => {
  it("assigns the same instant to different local dates per timezone", () => {
    const ms = Date.UTC(2025, 0, 1, 22, 30); // 22:30Z
    expect(localDateOf(ms, "UTC")).toBe("2025-01-01");
    expect(localDateOf(ms, "Africa/Nairobi")).toBe("2025-01-02"); // +03:00
    expect(localDateOf(ms, "America/Los_Angeles")).toBe("2025-01-01");
  });
  it("round-trips local wall time", () => {
    const ms = zonedToUtc("2025-06-15", "23:59", "Africa/Nairobi");
    expect(localDateOf(ms, "Africa/Nairobi")).toBe("2025-06-15");
    expect(localDateOf(ms + 60_000, "Africa/Nairobi")).toBe("2025-06-16");
  });
  it("handles daylight saving: spring-forward gap and fall-back", () => {
    const gap = zonedToUtc("2025-03-09", "02:30", "America/New_York"); // does not exist
    expect(localDateOf(gap, "America/New_York")).toBe("2025-03-09");
    const a = zonedToUtc("2025-03-09", "00:00", "America/New_York");
    const b = zonedToUtc("2025-03-10", "00:00", "America/New_York");
    expect(b - a).toBe(23 * 3600_000);
    const c = zonedToUtc("2025-11-02", "00:00", "America/New_York");
    const d = zonedToUtc("2025-11-03", "00:00", "America/New_York");
    expect(d - c).toBe(25 * 3600_000);
  });
  it("date arithmetic", () => {
    expect(addDays("2024-02-28", 2)).toBe("2024-03-01");
    expect(addMonthsClamped("2025-01-31", 1)).toBe("2025-02-28");
    expect(addMonthsClamped("2025-01-31", 2, 31)).toBe("2025-03-31");
    expect(weekdayOf("2025-01-05")).toBe(0);
    expect(startOfWeek("2025-01-05", 1)).toBe("2024-12-30");
  });
});

describe("money", () => {
  it("parses decimals without floating point error", () => {
    expect(parseMoney("0.1", "KES")).toBe(10);
    expect(parseMoney("0.30", "KES")).toBe(30);
    expect(parseMoney("1,250.50", "KES")).toBe(125050);
    expect(parseMoney("19.99", "USD")).toBe(1999);
    expect(parseMoney("100", "JPY")).toBe(100);
  });
  it("rejects excess precision and junk", () => {
    expect(parseMoney("1.005", "KES")).toBeNull();
    expect(parseMoney("abc", "KES")).toBeNull();
    expect(parseMoney("", "KES")).toBeNull();
    expect(parseMoney("1.50", "JPY")).toBeNull();
    expect(parseMoney("1.00", "JPY")).toBe(1);
  });
  it("formats and round-trips", () => {
    expect(formatMoney(125050, "KES")).toBe("KSh 1,250.50");
    expect(formatMoney(5, "KES")).toBe("KSh 0.05");
    expect(minorToDecimalString(125050, "KES")).toBe("1250.50");
    expect(formatMoney(-100000, "KES")).toBe("-KSh 1,000.00");
  });
  it("percent uses integer maths", () => {
    expect(percentOf(1, 3, 1)).toBe(33.3);
    expect(percentOf(0, 100)).toBe(0);
    expect(percentOf(5, 0)).toBe(0);
  });
});
