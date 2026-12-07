/** vite.config.ts define: mode=mock(UI 미리보기)일 때만 true. 일반 빌드에서는 false로 치환되어 mock 코드가 빠진다. */
declare const __MOCK__: boolean;

declare module "plotly.js-cartesian-dist-min" {
  import type * as Plotly from "plotly.js";
  const P: typeof Plotly;
  export default P;
}
declare module "react-plotly.js/factory" {
  import type { ComponentType } from "react";
  import type { PlotParams } from "react-plotly.js";
  export default function createPlotlyComponent(plotly: unknown): ComponentType<PlotParams>;
}
