// 모든 Plotly 그래프는 이 컴포넌트로 그린다.
// - 화면에 들어온 그래프만 그린다 (WebGL 개수 제한 회피, 팝업 즉시 열림). 최종 방식은 docs/decisions/popup-charts-decision.md
// - 컴포넌트가 사라지면 react-plotly가 Plotly.purge로 정리한다.
// - 테마 변경 시 데이터는 그대로 두고 layout 색만 바꾼다.
import { useEffect, useMemo, useRef, useState } from "react";
import createPlotlyComponent from "react-plotly.js/factory";
import Plotly from "plotly.js-cartesian-dist-min";
import type { Data, Layout, LegendClickEvent } from "plotly.js";
import { ChartNoAxesColumn, Maximize2 } from "lucide-react";
import type { ChartSpec, Columnar } from "@/lib/types";
import { groupPoints, traceType, WEBGL_THRESHOLD } from "@/lib/groupTraces";
import { assignColorSlots, colorFor, cssVar, OTHER_LABEL, symbolFor, topCategories } from "@/lib/colorMap";
import { themedLayout } from "@/lib/plotlyTheme";
import { useTheme } from "@/lib/theme";
import { usePopupCharts } from "@/components/common/chartStore";
import { Skeleton } from "@/components/ui/Skeleton";

const Plot = createPlotlyComponent(Plotly);

interface Props {
  chart: ChartSpec;
  data: Columnar | null;
  height?: number;
  hoverFields?: string[]; // hover에 보여줄 추가 컬럼 (예: lot, wafer, eqp)
  /** 범례 기준을 직접 정한다 (팝업 밖 화면용). 생략하면 판정 팝업의 공통 범례 기준을 따른다. */
  colorBy?: string | null;
}

/** 화면 근처에 들어왔는지. keep이면 한 번 들어온 뒤로는 계속 true (스크롤하며 추이를 볼 때 다시 그리지 않음) */
function useInView<T extends Element>(rootMargin: string, keep: boolean) {
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => {
      setInView(e.isIntersecting || keep);
      if (keep && e.isIntersecting) io.disconnect();
    }, { rootMargin });
    io.observe(el);
    return () => io.disconnect();
  }, [rootMargin, keep]);
  return { ref, inView };
}

/** 카드 제목: 파라미터 이름(단위) + 아래 작은 글씨로 부제목(예: 계측 스텝 이름). StatsTable도 같이 쓴다. */
export function ChartTitle({ chart }: { chart: Pick<ChartSpec, "title" | "subtitle"> }) {
  return (
    <div className="min-w-0">
      <div className="truncate text-sm font-medium tracking-[-0.01em]" title={chart.title}>{chart.title}</div>
      {chart.subtitle && (
        <div className="truncate text-xs text-muted-foreground" title={chart.subtitle}>{chart.subtitle}</div>
      )}
    </div>
  );
}

export default function ChartCard({ chart, data, height = 260, hoverFields = [], colorBy: colorByProp }: Props) {
  // SVG 그래프는 한 번 그리면 유지하고 미리 넉넉히 그린다. WebGL(점 1,500개 이상)은 개수 제한 때문에 화면 근처만 그린다.
  const webgl = chart.kind !== "box" && (data?.[chart.y ?? ""]?.length ?? 0) >= WEBGL_THRESHOLD;
  const { ref, inView } = useInView<HTMLDivElement>(webgl ? "300px" : "1200px", !webgl);
  const themeRev = useTheme((s) => s.revision);
  const popup = usePopupCharts();
  const colorBy = colorByProp === undefined ? popup.colorBy : colorByProp;
  const { hidden, toggle, isolate, shapes } = popup;

  const traces = useMemo<Data[]>(() => {
    if (chart.kind === "figure") return (chart.figure?.data as Data[]) ?? [];
    if (!data || !chart.y) return [];
    const keep = colorBy ? topCategories(data[colorBy] ?? []) : undefined;
    // 색 자리는 데이터셋 전체 범주로 정한다 → 같은 팝업의 모든 그래프에서 같은 값은 같은 색, 서로 다른 값은 다른 색
    const slots = assignColorSlots(keep ?? []);
    const groups = groupPoints(data, chart.x, chart.y, colorBy, keep);
    const total = groups.reduce((n, g) => n + g.y.length, 0);
    return groups.map((g) => {
      const customdata = g.index.map((i) => hoverFields.map((f) => data[f]?.[i] ?? ""));
      const hover = hoverFields.map((f, j) => `${f}: %{customdata[${j}]}`).join("<br>");
      const common = {
        name: g.name,
        legendgroup: g.name,
        visible: hidden.has(g.name) ? ("legendonly" as const) : true,
        marker: { color: colorFor(g.name, slots), size: 4 },
      };
      if (chart.kind === "box") {
        // x가 있으면 x 값(예: 변경 전/후)마다 상자를 나누고, 범례 기준별 상자를 나란히 놓는다 (layout.boxmode="group")
        return { ...common, type: "box", ...(chart.x ? { x: g.x } : {}), y: g.y, boxpoints: false } as Data;
      }
      if (chart.kind === "bar") {
        return {
          ...common, type: "bar", x: g.x, y: g.y,
          hovertemplate: `${chart.x_label ?? chart.x}: %{x}<br>${chart.y_label ?? chart.y}: %{y}<extra>%{fullData.name}</extra>`,
        } as Data;
      }
      if (chart.kind === "scatter") {
        // 4.4절: 범례 값마다 색과 모양을 함께 (모양 구분이 켜져 있으면). "기타"는 회색 빈 원. 점이 많으면 겹침을 줄인다
        const shaped = shapes && !!colorBy;
        common.marker = {
          ...common.marker,
          size: shaped ? 6 : 4,
          ...(shaped ? { symbol: symbolFor(g.name, slots) } : g.name === OTHER_LABEL ? { symbol: "circle-open" } : {}),
          ...(total >= WEBGL_THRESHOLD ? { opacity: 0.7 } : {}),
        } as typeof common.marker;
      }
      return {
        ...common,
        type: chart.kind === "line" ? "scatter" : traceType(total),
        mode: chart.kind === "line" ? "lines" : "markers",
        x: g.x, y: g.y, customdata,
        hovertemplate: `${chart.x_label ?? chart.x}: %{x}<br>${chart.y_label ?? chart.y}: %{y}${hover ? "<br>" + hover : ""}<extra>%{fullData.name}</extra>`,
      } as Data;
    });
    // themeRev: 테마가 바뀌면 범례 색(CSS 변수)도 다시 읽는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chart, data, colorBy, hidden, shapes, themeRev]);

  const layout = useMemo(() => {
    const extra = (chart.figure?.layout ?? {}) as Partial<Layout>;
    // 백엔드가 보낸 기준선(예: 변경 시점)에 색이 없으면 테마 축 색을 입힌다 → 다크 모드에서도 보인다
    const axis = cssVar("--chart-axis");
    const shapes = extra.shapes?.map((s) => ({ ...s, line: { color: axis, ...(s.line ?? {}) } }));
    // 박스는 좁은 칸에 들어가므로 글자를 줄이고 여백을 좁힌다. y축 제목(파라미터·단위)은 카드 제목과 같아 뺀다.
    const box = chart.kind === "box";
    return themedLayout({
      height,
      showlegend: true,
      ...(chart.kind === "scatter" ? { legend: { itemsizing: "constant" as const } } : {}),
      ...(box ? { margin: { l: 40, r: 8, t: 8, b: 28 }, font: { size: 10 } } : {}),
      ...extra,
      // 축 설정은 백엔드 값(예: 구간 순서)과 합친다
      xaxis: { title: { text: chart.x_label ?? "" }, ...(box ? { tickfont: { size: 12 } } : {}), ...(extra.xaxis ?? {}) },
      yaxis: {
        ...(box ? { title: { text: "" }, tickfont: { size: 10 }, automargin: true } : { title: { text: chart.y_label ?? "" } }),
        ...(extra.yaxis ?? {}),
      },
      ...(shapes ? { shapes } : {}),
      // 범례 기준이 박스의 x와 같으면(예: 변경 전/후) 구간마다 상자가 하나뿐이라 나란히 놓지 않는다
      ...(chart.kind === "box" && colorBy && colorBy === chart.x ? { boxmode: "overlay" as const } : {}),
      // 막대도 같다: 범례 기준이 x와 같으면(예: 장비별 막대) x마다 막대가 하나라 가운데에 놓는다
      ...(chart.kind === "bar" ? { barmode: colorBy && colorBy === chart.x ? ("overlay" as const) : ("group" as const) } : {}),
    });
  },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chart, height, themeRev, colorBy],
  );

  const names = traces.map((t) => String((t as { name?: string }).name));
  // 데이터 없음: 받은 데이터가 비었거나 y 값이 하나도 없을 때 (figure는 trace가 없을 때)
  const empty = data !== undefined && (chart.kind === "figure" ? traces.length === 0
    : !data || !chart.y || !(data[chart.y]?.some((v) => v != null && v !== "")));

  return (
    // isolate: Plotly 툴바(z-index 큼)가 팝업의 고정 머리줄 위로 올라오지 않게 카드 안에 가둔다
    <div className="surface isolate">
      <div className="flex items-start justify-between gap-2 px-4 pt-3">
        <ChartTitle chart={chart} />
        <button className="mt-0.5 shrink-0 text-muted-foreground hover:text-foreground" title="크게 보기" aria-label="크게 보기">
          <Maximize2 size={14} />
        </button>
      </div>
      <div ref={ref} style={{ height }}>
        {empty ? (
          <div className="flex h-full flex-col items-center justify-center gap-1.5 text-xs text-muted-foreground">
            <ChartNoAxesColumn size={20} strokeWidth={1.25} className="text-border-strong" aria-hidden />
            데이터 없음
          </div>
        ) : inView && data !== undefined ? (
          <Plot
            data={traces}
            layout={layout}
            config={{ displaylogo: false, responsive: true, modeBarButtonsToRemove: ["lasso2d", "select2d"] }}
            style={{ width: "100%", height }}
            useResizeHandler
            onLegendClick={(e: Readonly<LegendClickEvent>) => {
              toggle(names[e.curveNumber]);
              return false; // 팝업 안 모든 그래프에 같이 적용
            }}
            onLegendDoubleClick={(e: Readonly<LegendClickEvent>) => {
              isolate(names[e.curveNumber], names);
              return false;
            }}
          />
        ) : (
          <div className="h-full px-4 pt-2 pb-4" role="status" aria-label="그래프 준비 중"><Skeleton className="h-full" /></div>
        )}
      </div>
    </div>
  );
}
