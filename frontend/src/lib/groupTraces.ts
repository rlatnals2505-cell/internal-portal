// 범례 기준(colorBy)에 따라 컬럼 단위 데이터를 그룹별 trace로 나눈다. 데이터는 한 번만 받고 브라우저에서 즉시 재계산.
import type { Columnar } from "@/lib/types";
import { OTHER_LABEL } from "@/lib/colorMap";

export const WEBGL_THRESHOLD = 1500;

export interface GroupedPoints {
  name: string;
  x: unknown[];
  y: unknown[];
  index: number[]; // 원본 행 번호 (hover customdata용)
}

export function groupPoints(
  data: Columnar, x: string | null, y: string, colorBy: string | null, keep?: Set<string>,
): GroupedPoints[] {
  const ys = data[y] ?? [];
  const xs = x ? data[x] ?? [] : [];
  const gs = colorBy ? data[colorBy] ?? [] : [];
  const groups = new Map<string, GroupedPoints>();
  for (let i = 0; i < ys.length; i++) {
    let name = colorBy ? (gs[i] == null ? "(없음)" : String(gs[i])) : "전체";
    if (keep && !keep.has(name)) name = OTHER_LABEL;
    let g = groups.get(name);
    if (!g) groups.set(name, (g = { name, x: [], y: [], index: [] }));
    if (x) g.x.push(xs[i]);
    g.y.push(ys[i]);
    g.index.push(i);
  }
  // "기타"는 항상 마지막, 나머지는 이름순 (범례 순서 고정)
  return [...groups.values()].sort((a, b) =>
    a.name === OTHER_LABEL ? 1 : b.name === OTHER_LABEL ? -1 : a.name.localeCompare(b.name, "ko"));
}

export function traceType(pointCount: number): "scattergl" | "scatter" {
  return pointCount >= WEBGL_THRESHOLD ? "scattergl" : "scatter";
}
