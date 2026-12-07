import { describe, expect, it } from "vitest";
import { formatDateTime, formatNumber } from "@/lib/format";

describe("formatDateTime", () => {
  it("UTC ISO 문자열을 브라우저 로컬 시각으로 보여 준다", () => {
    const local = new Date(2026, 0, 2, 3, 4); // 로컬 2026-01-02 03:04
    expect(formatDateTime(local.toISOString())).toBe("2026-01-02 03:04");
  });
  it("빈 값·잘못된 값", () => {
    expect(formatDateTime(null)).toBe("");
    expect(formatDateTime("not a date")).toBe("not a date");
  });
});

describe("formatNumber", () => {
  it("자릿수", () => {
    expect(formatNumber(1.234, 2)).toBe("1.23");
    expect(formatNumber(7)).toBe("7");
    expect(formatNumber(Number.NaN)).toBe("");
  });
});
