// 값별 색 고정: 같은 장비는 어느 그래프·항목에서든 가능한 한 같은 색. 상위 PALETTE_SIZE개 외는 "기타" 회색.
export const PALETTE_SIZE = 12;
export const OTHER_LABEL = "기타";

export function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** 문자열 → 0..PALETTE_SIZE-1 선호 색 자리 (값 순서와 무관) */
export function stableIndex(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) h = Math.imul(h ^ value.charCodeAt(i), 16777619);
  return Math.abs(h) % PALETTE_SIZE;
}

/**
 * 한 화면(팝업)에 함께 보이는 값들에 색 자리를 나눠 준다.
 * 각 값은 해시로 정한 선호 자리를 쓰고, 이미 쓰인 자리면 다음 빈 자리로 옮긴다 (해시 충돌로 두 값이 같은 색이 되는 것을 막음).
 * 같은 값 집합이면 항상 같은 결과. 값이 PALETTE_SIZE개 이하면 겹치는 색이 없다.
 */
export function assignColorSlots(names: Iterable<string>): Map<string, number> {
  const sorted = [...new Set(names)].filter((n) => n !== OTHER_LABEL).sort((a, b) => a.localeCompare(b, "ko"));
  const used = new Set<number>();
  const out = new Map<string, number>();
  for (const name of sorted) {
    const preferred = stableIndex(name);
    let slot = preferred;
    if (used.size < PALETTE_SIZE) {
      while (used.has(slot)) slot = (slot + 1) % PALETTE_SIZE;
    }
    used.add(slot);
    out.set(name, slot);
  }
  return out;
}

/** 값 → 테마 색 (CSS 변수 값). slots는 assignColorSlots 결과. */
export function colorFor(value: string, slots?: Map<string, number>): string {
  if (value === OTHER_LABEL) return cssVar("--chart-other");
  const slot = slots?.get(value) ?? stableIndex(value);
  return cssVar(`--chart-${slot + 1}`);
}

/** 개수가 많은 상위 maxColors개만 남기고 나머지는 "기타"로 묶을 값 목록을 돌려준다. 개수가 같으면 이름순. */
export function topCategories(values: unknown[], maxColors = PALETTE_SIZE): Set<string> {
  const counts = new Map<string, number>();
  for (const v of values) {
    const k = v == null ? "(없음)" : String(v);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ko"));
  return new Set(ranked.slice(0, maxColors).map(([k]) => k));
}

/**
 * 스캐터 마커 모양 (design-system-v2.md 4.4절). 색 자리(slot)에 묶어 같은 값은 늘 같은 색·같은 모양.
 * 작은 크기에서도 구분되는 6종을 두 번씩, 비슷한 색 쌍(1·8, 2·9, 3·11, 4·10)에는 다른 모양.
 */
export const SYMBOLS = [
  "circle", "square", "diamond", "triangle-up", "triangle-down", "x",
  "square", "diamond", "triangle-up", "circle", "x", "triangle-down",
] as const;
export const OTHER_SYMBOL = "circle-open";

/** 값 → 마커 모양. "기타"는 빈 원. slots는 assignColorSlots 결과 (colorFor와 같은 자리). */
export function symbolFor(value: string, slots?: Map<string, number>): string {
  if (value === OTHER_LABEL) return OTHER_SYMBOL;
  return SYMBOLS[slots?.get(value) ?? stableIndex(value)];
}
