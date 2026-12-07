// 통계 요약표 (ChartSpec.kind = "stats"). 같은 줄의 그래프와 같은 데이터·범례 기준을 쓴다.
// - 열: 범례 값 × x 구간 (예: EQ01 × 변경 전/후). 범례 기준이 없거나 x와 같으면 x 구간만.
// - 행: N, AVG, STD, MIN, MAX, RANGE, p (두 번째 구간부터, 첫 구간 대비 Welch t-test)
// - 범례에서 숨긴 값은 표에서도 뺀다. 색 점은 그래프와 같은 색.
import { useMemo } from "react";
import clsx from "clsx";
import type { ChartSpec, Columnar } from "@/lib/types";
import { groupPoints } from "@/lib/groupTraces";
import { assignColorSlots, colorFor, topCategories } from "@/lib/colorMap";
import { useTheme } from "@/lib/theme";
import { usePopupCharts } from "@/components/common/chartStore";
import { ChartTitle } from "@/components/common/ChartCard";
import { fmtP, fmtStat as fmt, summarize, welchTTest, type Stat, type TTest } from "@/lib/stats";

const ALPHA = 0.05; // 이 값보다 p가 작으면 강조

interface Row { group: string; color: string | null; part: string; stat: Stat; test: TTest | null; first: boolean }

interface Props {
  chart: ChartSpec;
  data: Columnar | null;
  height?: number;
}

export default function StatsTable({ chart, data, height = 260 }: Props) {
  const { colorBy: popupColorBy, hidden } = usePopupCharts();
  const themeRev = useTheme((s) => s.revision);
  // 범례 기준이 구간 컬럼과 같으면(변경 전/후) 범례로 다시 나누지 않는다
  const colorBy = popupColorBy && popupColorBy !== chart.x ? popupColorBy : null;

  const rows = useMemo<Row[]>(() => {
    if (!data || !chart.y) return [];
    const keep = colorBy ? topCategories(data[colorBy] ?? []) : undefined;
    const slots = assignColorSlots(keep ?? []);
    const order = ((chart.figure?.layout as { xaxis?: { categoryarray?: string[] } } | undefined)?.xaxis?.categoryarray)
      ?? [...new Set((chart.x ? data[chart.x] ?? [] : []).map(String))];
    const out: Row[] = [];
    for (const g of groupPoints(data, chart.x, chart.y, colorBy, keep)) {
      if (hidden.has(g.name)) continue;
      const parts = chart.x ? order : ["전체"];
      let base: Stat | null = null;
      parts.forEach((part, i) => {
        const ys = chart.x ? g.y.filter((_, j) => String(g.x[j]) === part) : g.y;
        const stat = summarize(ys);
        out.push({
          group: colorBy ? g.name : "", color: colorBy ? colorFor(g.name, slots) : null, part, stat,
          test: base ? welchTTest(base, stat) : null, first: i === 0,
        });
        base ??= stat;
      });
    }
    return out;
    // themeRev: 테마가 바뀌면 색(CSS 변수)을 다시 읽는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chart, data, colorBy, hidden, themeRev]);

  // 행 = 통계 항목, 열 = (범례 값 ×) 구간
  const groups = rows.reduce<{ group: string; color: string | null; cols: Row[] }[]>((acc, r) => {
    if (r.first) acc.push({ group: r.group, color: r.color, cols: [] });
    acc[acc.length - 1].cols.push(r);
    return acc;
  }, []);
  const cols = groups.flatMap((g) => g.cols);
  // 범례 값이 바뀌는 열 앞에 세로 구분선
  const sep = (r: Row, i: number) => r.first && i > 0 && "border-l border-border";
  const label = "sticky left-0 z-[1] bg-surface px-2 py-1 text-left font-medium text-muted-foreground";
  const num = "px-2 py-1 text-right tabular-nums";
  const STAT_ROWS: { key: string; title?: string; cell: (r: Row) => string | number }[] = [
    { key: "N", cell: (r) => r.stat.n },
    { key: "AVG", cell: (r) => fmt(r.stat.mean) },
    { key: "STD", cell: (r) => fmt(r.stat.sd) },
    { key: "MIN", cell: (r) => fmt(r.stat.min) },
    { key: "MAX", cell: (r) => fmt(r.stat.max) },
    { key: "RANGE", cell: (r) => fmt(r.stat.range) },
  ];

  return (
    <div className="surface flex flex-col">
      <div className="px-4 pt-3"><ChartTitle chart={chart} /></div>
      <div className="min-h-0 flex-1 overflow-auto px-2" style={{ height: height - 20 }}>
        {!data ? (
          <div className="flex h-full items-center justify-center text-xs text-muted-foreground">불러오는 중</div>
        ) : (
          <table className="w-full whitespace-nowrap text-xs">
            <thead className="sticky top-0 z-[2] bg-surface text-muted-foreground">
              {colorBy && (
                <tr>
                  <th className={label} />
                  {groups.map((g, i) => (
                    <th key={g.group} colSpan={g.cols.length}
                      className={clsx("px-2 pt-1 text-right font-medium text-foreground", i > 0 && "border-l border-border")}>
                      <span className="inline-flex items-center gap-1">
                        <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: g.color ?? undefined }} />
                        {g.group}
                      </span>
                    </th>
                  ))}
                </tr>
              )}
              <tr className="border-b border-border">
                <th className={label}>{colorBy ? "" : "구간"}</th>
                {cols.map((r, i) => (
                  <th key={`${r.group}:${r.part}`} className={clsx("px-2 py-1 text-right font-medium", sep(r, i))}>{r.part}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {STAT_ROWS.map((s) => (
                <tr key={s.key}>
                  <th scope="row" className={label}>{s.key}</th>
                  {cols.map((r, i) => (
                    <td key={`${r.group}:${r.part}`} className={clsx(num, sep(r, i))}>{s.cell(r)}</td>
                  ))}
                </tr>
              ))}
              <tr className="border-t border-border">
                <th scope="row" className={label} title="Welch t-test (양측), 첫 구간 대비">p</th>
                {cols.map((r, i) => (
                  <td key={`${r.group}:${r.part}`}
                    className={clsx(num, sep(r, i), r.test && r.test.p < ALPHA && "font-semibold text-danger")}
                    title={r.test ? `t = ${r.test.t.toFixed(3)}, df = ${r.test.df.toFixed(1)}` : undefined}>
                    {r.first ? "" : fmtP(r.test?.p ?? null)}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        )}
      </div>
      <div className="px-3 py-1 text-xs text-muted-foreground">
        p: Welch t-test ({rows[0]?.part ?? "첫 구간"} 대비),<span className="font-semibold text-danger">굵게</span> = p &lt; {ALPHA}
      </div>
    </div>
  );
}
