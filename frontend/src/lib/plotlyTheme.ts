// Plotly는 앱 CSS를 자동으로 따라가지 않으므로, 현재 테마 변수에서 색을 읽어 layout에 넣는다.
// 테마 전환 시에는 데이터를 다시 그리지 않고 이 layout만 바꾼다 (Plotly.relayout과 같은 효과).
import type { Layout } from "plotly.js";
import { cssVar } from "@/lib/colorMap";

export function themedLayout(base: Partial<Layout> = {}): Partial<Layout> {
  const axis = cssVar("--chart-axis");
  const grid = cssVar("--chart-grid");
  const text = cssVar("--chart-text");
  // 축선은 지우고 격자만 1px로: 데이터가 먼저 보이게
  const ax = { color: axis, gridcolor: grid, zerolinecolor: grid, linecolor: grid, showline: false, ticks: "" as const };
  return {
    ...base,
    paper_bgcolor: "rgba(0,0,0,0)",
    plot_bgcolor: "rgba(0,0,0,0)",
    font: { family: "Pretendard Variable, Pretendard, Malgun Gothic, sans-serif", size: 11, color: text, ...(base.font ?? {}) },
    margin: { l: 52, r: 16, t: 12, b: 40, ...(base.margin ?? {}) },
    xaxis: { ...ax, ...(base.xaxis ?? {}) },
    yaxis: { ...ax, ...(base.yaxis ?? {}) },
    legend: { orientation: "h", y: -0.2, font: { size: 10, color: text }, ...(base.legend ?? {}) },
    uirevision: base.uirevision ?? "keep", // 범례 기준을 바꿔도 확대 상태 유지
    hoverlabel: { font: { family: "Pretendard Variable, sans-serif" } },
  };
}
