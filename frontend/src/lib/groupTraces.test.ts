import { describe, expect, it } from "vitest";
import { groupPoints, traceType } from "@/lib/groupTraces";

describe("groupPoints", () => {
  const data = { x: [1, 2, 3, 4], y: [10, 20, 30, 40], eqp: ["EQ2", "EQ1", "EQ2", null] };

  it("범례 기준별로 나누고 이름순 정렬", () => {
    const g = groupPoints(data, "x", "y", "eqp");
    expect(g.map((t) => t.name)).toEqual(["(없음)", "EQ1", "EQ2"]);
    expect(g.find((t) => t.name === "EQ2")?.y).toEqual([10, 30]);
  });

  it("상위 목록 밖은 기타로 묶고 맨 뒤", () => {
    const g = groupPoints(data, "x", "y", "eqp", new Set(["EQ2"]));
    expect(g.map((t) => t.name)).toEqual(["EQ2", "기타"]);
  });

  it("점 개수에 따라 WebGL 선택", () => {
    expect(traceType(1499)).toBe("scatter");
    expect(traceType(1500)).toBe("scattergl");
  });
});
