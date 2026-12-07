// 공통 '대시보드' 화면 (대시보드형 프로젝트: 판정 없이 지표만 보여 준다). 프로젝트는 code만 넘기면 된다.
// 구성: 기간 → KPI 한 줄 → 지표마다 한 줄 [일자별 추이 | 묶음 기준별 막대] → 요약표. 무엇을 그릴지는 백엔드 build_dashboard가 정한다.
import { lazy, Suspense, useEffect, useState } from "react";
import { RefreshCw, RotateCcw } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { useServerFilters } from "@/components/common/FilterBar";
import { usePopupCharts } from "@/components/common/chartStore";
import DataAsOf from "@/components/common/DataAsOf";
import ErrorState from "@/components/common/ErrorState";
import PageHeader from "@/components/common/PageHeader";
import { StatGroup, StatTile } from "@/components/common/StatTile";
import PageContainer from "@/components/layout/PageContainer";
import { PageSkeleton, Skeleton } from "@/components/ui/Skeleton";
import { api } from "@/lib/api";
import { formatNumber } from "@/lib/format";
import { qk, useDashboard, useMeta } from "@/lib/queries";
import { useUrlState } from "@/lib/urlState";
import type { ChartSpec, Dashboard, DashboardTable, Kpi, ProjectMeta } from "@/lib/types";

// 그래프 라이브러리(Plotly 약 1.4MB)는 KPI를 먼저 보여 주고 따로 불러온다
const ChartCard = lazy(() => import("@/components/common/ChartCard"));

export default function DashboardPage({ code }: { code: string }) {
  const meta = useMeta(code);
  const server = useServerFilters(meta.data);
  const dash = useDashboard(code, server);
  const qc = useQueryClient();
  const reset = usePopupCharts((s) => s.reset);
  // 범례에서 숨긴 항목은 이 화면의 모든 그래프에 같이 적용된다. 화면에 들어올 때 비운다.
  useEffect(() => reset(meta.data?.default_color_by || null), [reset, meta.data?.default_color_by]);

  const refresh = async () => {
    // [새로고침]: 서버 캐시를 건너뛰고 다시 조회
    const qs = new URLSearchParams({ ...server, refresh: "true" }).toString();
    qc.setQueryData(qk.dashboard(code, server), await api<Dashboard>(`/api/projects/${code}/dashboard?${qs}`));
  };

  if (meta.isError) return <PageContainer size="full"><ErrorState error={meta.error} /></PageContainer>;
  if (!meta.data) return <PageContainer size="full"><PageSkeleton blocks={3} /></PageContainer>;
  const d = dash.data;

  return (
    <PageContainer size="full">
      <PageHeader
        overline="대시보드"
        title={meta.data.name}
        aside={<>
          <DataAsOf value={d?.data_as_of} realtime={meta.data.refresh_mode === "realtime"} />
          <button className="btn-ghost" onClick={() => void refresh()} aria-label="새로고침" title="새로고침">
            <RefreshCw size={15} strokeWidth={1.5} />
          </button>
        </>}
      />
      <PeriodFilter meta={meta.data} />
      {dash.isError && <ErrorState error={dash.error} onRetry={() => void dash.refetch()} />}
      {!d && !dash.isError && <DashboardSkeleton />}
      {d && (
        <div className={clsx("flex flex-col transition-opacity", dash.isPlaceholderData && "opacity-60")}
          style={{ gap: "var(--section-gap)" }}>
          {d.kpis.length > 0 && <KpiRow kpis={d.kpis} />}
          <Charts dash={d} colorBy={meta.data.default_color_by || null} />
          {d.tables.map((t) => <SummaryTable key={t.id} table={t} />)}
        </div>
      )}
    </PageContainer>
  );
}

function DashboardSkeleton() {
  return (
    <div role="status" aria-label="불러오는 중" className="flex flex-col" style={{ gap: "var(--section-gap)" }}>
      <Skeleton className="h-20" />
      <div className="grid grid-cols-[2fr_1fr] gap-4"><Skeleton className="h-72" /><Skeleton className="h-72" /></div>
    </div>
  );
}

/** 조회 기간 (URL의 from/to). 판정 화면의 상태·검색 필터는 없다. */
function PeriodFilter({ meta }: { meta: ProjectMeta }) {
  const { set } = useUrlState();
  const server = useServerFilters(meta);
  const [draft, setDraft] = useState(server);
  const key = JSON.stringify(server);
  const [synced, setSynced] = useState(key);
  if (synced !== key) { // URL이 바뀌면(초기화, 뒤로 가기) 입력값도 맞춘다
    setSynced(key);
    setDraft(server);
  }
  const period = meta.filters.find((f) => f.server && f.kind === "date_range");
  if (!period) return null;
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="flex flex-col gap-1.5">
        <span className="field-label">{period.label}</span>
        <span className="flex items-center gap-2">
          <input type="date" aria-label={`${period.label} 시작`} className="field tnum" value={draft.from ?? ""}
            onChange={(e) => setDraft({ ...draft, from: e.target.value })} />
          <span className="text-muted-foreground">–</span>
          <input type="date" aria-label={`${period.label} 끝`} className="field tnum" value={draft.to ?? ""}
            onChange={(e) => setDraft({ ...draft, to: e.target.value })} />
        </span>
      </label>
      <button className="btn btn-primary" onClick={() => set(draft)}>조회</button>
      <button className="btn border-transparent bg-transparent text-muted-foreground hover:text-foreground"
        onClick={() => set({ from: null, to: null })}>
        <RotateCcw size={14} strokeWidth={1.5} /> 기본 기간
      </button>
    </div>
  );
}

/** KPI 한 줄. 변화량은 색이 아니라 ▲▼ 기호로 (지표마다 오르는 게 좋은지 나쁜지가 달라서) */
function KpiRow({ kpis }: { kpis: Kpi[] }) {
  return (
    <StatGroup label="주요 지표" min={180}>
      {kpis.map((k) => (
        <StatTile key={k.label} label={k.label} value={formatNumber(k.value, k.digits) || "-"} unit={k.unit}
          sub={<>
            {k.delta != null && (
              <span className="mr-1.5 text-foreground">
                {k.delta > 0 ? "▲" : k.delta < 0 ? "▼" : "–"} {formatNumber(Math.abs(k.delta), k.digits)}
              </span>
            )}
            {k.delta != null && k.delta_label}
            {k.hint && <span className="block">{k.hint}</span>}
          </>} />
      ))}
    </StatGroup>
  );
}

/** 같은 row의 그래프는 한 줄에 나란히 (추이는 넓게, 나머지는 좁게). row가 없으면 두 칸 격자. */
function Charts({ dash, colorBy }: { dash: Dashboard; colorBy: string | null }) {
  const rows: { key: string; charts: ChartSpec[] }[] = [];
  for (const c of dash.charts) {
    const key = c.row ?? `__${c.id}`;
    const r = rows.find((x) => x.key === key);
    if (r) r.charts.push(c);
    else rows.push({ key, charts: [c] });
  }
  if (!rows.length) return null;
  return (
    <Suspense fallback={<Skeleton className="h-72" />}>
      <div className="flex flex-col gap-4">
        {rows.map((r) => (
          <div key={r.key} className="grid gap-4"
            style={{ gridTemplateColumns: r.charts.map((c) => (c.kind === "line" || c.kind === "scatter" ? "2fr" : "1fr")).join(" ") }}>
            {r.charts.map((c) => (
              <div key={c.id} className="min-w-0">
                <ChartCard chart={c} data={dash.datasets[c.data_ref ?? ""] ?? null} height={280} colorBy={colorBy} />
              </div>
            ))}
          </div>
        ))}
      </div>
    </Suspense>
  );
}

function SummaryTable({ table }: { table: DashboardTable }) {
  return (
    <section>
      <h2 className="mb-3 text-sm font-medium tracking-[-0.01em]">{table.title}</h2>
      <div className="surface overflow-auto">
        <table className="data-table">
          <thead>
            <tr>{table.columns.map((c) => <th key={c.name} className={c.kind === "number" ? "num" : undefined}>{c.label}</th>)}</tr>
          </thead>
          <tbody>
            {table.rows.map((r, i) => (
              <tr key={i} className="hover:bg-muted/70">
                {table.columns.map((c) => (
                  <td key={c.name} className={c.kind === "number" ? "num tnum" : undefined}>
                    {(c.kind === "number" ? formatNumber(r[c.name], c.digits) : String(r[c.name] ?? "")) || "-"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
