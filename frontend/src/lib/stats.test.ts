import { describe, expect, it } from "vitest";
import { fmtP, fmtStat, summarize, tTwoSidedP, welchTTest } from "@/lib/stats";

describe("summarize", () => {
  it("빈 값·NaN은 빼고 표본 표준편차를 낸다", () => {
    const s = summarize([2, 4, null, 4, 4, NaN, 5, 5, 7, 9]);
    expect(s.n).toBe(8);
    expect(s.mean).toBe(5);
    expect(s.sd).toBeCloseTo(2.138, 3);
  });
  it("값이 없거나 하나면 표준편차는 NaN", () => {
    expect(summarize([]).n).toBe(0);
    expect(Number.isNaN(summarize([1]).sd)).toBe(true);
  });
});

describe("summarize min·max·range", () => {
  it("최소·최대·범위", () => {
    const s = summarize([3, null, -1, 7]);
    expect([s.min, s.max, s.range]).toEqual([-1, 7, 8]);
  });
});

describe("t 분포 p 값", () => {
  it("닫힌 식이 있는 자유도와 일치", () => {
    expect(tTwoSidedP(1.5, 1)).toBeCloseTo(1 - (2 * Math.atan(1.5)) / Math.PI, 8); // df=1: 코시 분포
    expect(tTwoSidedP(2, 2)).toBeCloseTo(1 - 2 / Math.sqrt(6), 8); // df=2
  });
  it("t 분포표 임계값", () => {
    expect(tTwoSidedP(2.228139, 10)).toBeCloseTo(0.05, 4);
    expect(tTwoSidedP(1.959964, 1e6)).toBeCloseTo(0.05, 4); // 자유도가 크면 정규분포
    expect(tTwoSidedP(0, 5)).toBeCloseTo(1, 8);
  });
});

describe("welchTTest", () => {
  it("t와 자유도 (Welch–Satterthwaite)", () => {
    const r = welchTTest(summarize([2, 4, 4, 4, 5, 5, 7, 9]), summarize([6, 7, 8, 9, 10, 11, 12, 15, 9]))!;
    expect(r.t).toBeCloseTo(3.937363, 5);
    expect(r.df).toBeCloseTo(14.786923, 5);
    expect(r.p).toBeGreaterThan(0.001);
    expect(r.p).toBeLessThan(0.002);
  });
  it("비교할 수 없으면 null", () => {
    expect(welchTTest(summarize([1]), summarize([1, 2, 3]))).toBeNull();
    expect(welchTTest(summarize([2, 2]), summarize([2, 2]))).toBeNull();
  });
});

describe("fmtStat", () => {
  it("p 값 표시", () => {
    expect(fmtP(0.0004)).toBe("<0.001");
    expect(fmtP(0.04567)).toBe("0.046");
    expect(fmtP(null)).toBe("-");
  });

  it("크기에 따라 자릿수를 맞춘다", () => {
    expect(fmtStat(5012.37)).toBe("5012");
    expect(fmtStat(120.44)).toBe("120.4");
    expect(fmtStat(-1.234)).toBe("-1.23");
    expect(fmtStat(0.08123)).toBe("0.0812");
    expect(fmtStat(NaN)).toBe("-");
  });
});
