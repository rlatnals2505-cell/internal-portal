import { describe, expect, it } from "vitest";
import { assignColorSlots, OTHER_LABEL, PALETTE_SIZE, SYMBOLS, symbolFor, topCategories } from "@/lib/colorMap";

describe("assignColorSlots", () => {
  it("해시가 겹치는 값도 서로 다른 색 자리를 받는다", () => {
    // 해시만 쓰면 EQ04·EQ08, R1·R10 등이 같은 색이 된다
    const eqps = Array.from({ length: 8 }, (_, i) => `EQ0${i + 1}`);
    const recipes = Array.from({ length: 12 }, (_, i) => `R${i + 1}`);
    for (const names of [eqps, recipes]) {
      const slots = assignColorSlots(names);
      expect(new Set(slots.values()).size).toBe(names.length);
      for (const s of slots.values()) {
        expect(s).toBeGreaterThanOrEqual(0);
        expect(s).toBeLessThan(PALETTE_SIZE);
      }
    }
  });

  it("입력 순서와 무관하게 같은 결과", () => {
    const a = assignColorSlots(["EQ01", "EQ04", "EQ08", "EQ02"]);
    const b = assignColorSlots(["EQ08", "EQ02", "EQ01", "EQ04"]);
    expect([...a.entries()].sort()).toEqual([...b.entries()].sort());
  });

  it("기타는 색 자리를 쓰지 않는다", () => {
    expect(assignColorSlots(["EQ01", OTHER_LABEL]).has(OTHER_LABEL)).toBe(false);
  });
});

describe("topCategories", () => {
  it("기본 개수는 팔레트 크기, 개수가 같으면 이름순", () => {
    const values = Array.from({ length: 20 }, (_, i) => `V${String(i).padStart(2, "0")}`);
    const keep = topCategories(values);
    expect(keep.size).toBe(PALETTE_SIZE);
    expect(keep.has("V00")).toBe(true);
    expect(keep.has("V19")).toBe(false);
  });
});

describe("symbolFor (마커 모양, design-system-v2.md 4.4절)", () => {
  it("값이 12개 이하면 (색 자리, 모양) 쌍이 겹치지 않고, 같은 입력이면 같은 결과", () => {
    const names = Array.from({ length: 12 }, (_, i) => `EQ${String(i + 1).padStart(2, "0")}`);
    const slots = assignColorSlots(names);
    const pairs = names.map((n) => `${slots.get(n)}:${symbolFor(n, slots)}`);
    expect(new Set(pairs).size).toBe(12);
    const again = assignColorSlots([...names].reverse());
    expect(names.map((n) => symbolFor(n, again))).toEqual(names.map((n) => symbolFor(n, slots)));
  });

  it("비슷한 색 쌍(1·8, 2·9, 3·11, 4·10)은 모양이 다르다", () => {
    for (const [a, b] of [[1, 8], [2, 9], [3, 11], [4, 10]]) expect(SYMBOLS[a - 1]).not.toBe(SYMBOLS[b - 1]);
    expect(new Set(SYMBOLS).size).toBe(6);
  });

  it("'기타'는 항상 빈 원", () => {
    expect(symbolFor(OTHER_LABEL, assignColorSlots(["A"]))).toBe("circle-open");
  });
});
