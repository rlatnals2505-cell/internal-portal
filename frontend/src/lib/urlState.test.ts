import { describe, expect, it } from "vitest";
import { defaultPeriod, localDate } from "@/lib/urlState";

describe("defaultPeriod", () => {
  it("로컬 날짜 기준: 이른 새벽에도 오늘이 기간에 포함된다", () => {
    // 로컬 시각 12월 5일 01:00 (KST라면 UTC로는 12월 4일 16:00)
    const now = new Date(2026, 11, 5, 1, 0);
    expect(localDate(now)).toBe("2026-12-05");
    expect(defaultPeriod(60, now)).toEqual({ from: "2026-10-07", to: "2026-12-06" });
  });
});
