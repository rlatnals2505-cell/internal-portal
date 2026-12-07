// 공통 '판정 대상' 화면: 필터 → 요약 → 리스트 → 판정 팝업. 프로젝트는 code만 넘기면 된다.
// 판정 단계가 있는 프로젝트(meta.stages)는 stage를 넘기면 그 단계의 컬럼·필터·범례로 보이고, API에 stage가 붙는다.
import { lazy, Suspense, useCallback, useMemo, useState } from "react";
import type { SortingState } from "@tanstack/react-table";
import { RefreshCw } from "lucide-react";
import DataTable from "@/components/common/DataTable";
import FilterBar, { useClientFilter, useServerFilters } from "@/components/common/FilterBar";
import SummaryStats from "@/components/common/SummaryStats";
import DataAsOf from "@/components/common/DataAsOf";
import PageHeader from "@/components/common/PageHeader";
import ErrorState from "@/components/common/ErrorState";
import ExportButton from "@/components/common/ExportButton";
import { useItems, useMe, useMeta } from "@/lib/queries";
import { useUrlState } from "@/lib/urlState";
import { api } from "@/lib/api";
import { useQueryClient } from "@tanstack/react-query";
import type { ItemRow, ProjectMeta } from "@/lib/types";
import PageContainer from "@/components/layout/PageContainer";
import { PageSkeleton } from "@/components/ui/Skeleton";

// 판정 팝업(그래프 라이브러리 Plotly 약 1.4MB 포함)은 팝업을 처음 열 때 불러온다 → 리스트가 바로 뜬다.
const JudgmentDialog = lazy(() => import("@/components/common/JudgmentDialog"));

// 로딩 중에도 같은 배열을 넘긴다. 매번 새 []를 만들면 DataTable → onOrderChange → setOrder로 렌더가 끝없이 반복된다.
const NO_ROWS: ItemRow[] = [];

/** 단계의 컬럼·필터·범례로 바꾼 meta (기본 단계는 그대로). 팝업 제목에도 단계 이름을 붙인다. */
export function stageMeta(meta: ProjectMeta | undefined, stage?: string): ProjectMeta | undefined {
  const st = stage ? meta?.stages?.find((s) => s.code === stage) : undefined;
  if (!meta || !st) return meta;
  return {
    ...meta, name: `${meta.name} · ${st.label}`, columns: st.columns, filters: st.filters, color_by: st.color_by,
    color_by_labels: st.color_by_labels, default_color_by: st.default_color_by,
  };
}

export default function JudgePage({ code, stage }: { code: string; stage?: string }) {
  const rawMeta = useMeta(code);
  const metaData = useMemo(() => stageMeta(rawMeta.data, stage), [rawMeta.data, stage]);
  const meta = { ...rawMeta, data: metaData };
  const me = useMe();
  const baseServer = useServerFilters(meta.data);
  const server = useMemo(() => (stage ? { ...baseServer, stage } : baseServer), [baseServer, stage]);
  const items = useItems(code, server);
  const allRows = items.data?.rows ?? NO_ROWS;
  const rows = useClientFilter(meta.data, allRows);
  const { get, set } = useUrlState();
  const qc = useQueryClient();
  const [order, setOrder] = useState<string[]>([]);

  const sorting: SortingState = useMemo(() => {
    const s = get("sort");
    return s ? [{ id: s.replace(/^-/, ""), desc: s.startsWith("-") }] : [];
  }, [get]);

  const openKey = get("item");
  const role = me.data?.is_admin ? "manager" : me.data?.roles[code];
  const canJudge = role === "judge" || role === "manager";
  const onOrderChange = useCallback((keys: string[]) => setOrder(keys), []);

  const refresh = async () => {
    // [새로고침]: 서버 캐시를 건너뛰고 다시 조회 (같은 조건은 1분에 한 번만 실제 조회)
    const qs = new URLSearchParams({ ...server, refresh: "true" }).toString();
    const fresh = await api(`/api/projects/${code}/items?${qs}`);
    qc.setQueryData(["items", code, server], fresh);
  };

  if (meta.isError) return <PageContainer><ErrorState error={meta.error} /></PageContainer>;
  if (!meta.data) return <PageContainer><PageSkeleton /></PageContainer>;

  return (
    <PageContainer size="full">
      <PageHeader
        overline={stage ? meta.data.stages?.find((s) => s.code === stage)?.label ?? "판정 대상"
          : meta.data.stages?.length ? meta.data.default_stage_label ?? "판정 대상" : "판정 대상"}
        title={meta.data.name}
        aside={<>
          <DataAsOf value={items.data?.data_as_of} realtime={meta.data.refresh_mode === "realtime"} />
          <button className="btn-ghost" onClick={() => void refresh()} aria-label="새로고침" title="새로고침">
            <RefreshCw size={15} strokeWidth={1.5} />
          </button>
        </>}
      />
      {items.data && <SummaryStats summary={items.data.summary} codes={meta.data.result_codes} />}
      <FilterBar meta={meta.data} rows={allRows} onQuery={() => undefined} />
      {items.isError && <ErrorState error={items.error} onRetry={() => void items.refetch()} />}
      <div className="-mb-3 flex items-center justify-between gap-4">
        <span className="text-sm text-muted-foreground">
          <b className="tnum font-semibold text-foreground">{rows.length.toLocaleString()}</b>건 표시
        </span>
        <ExportButton
          path={`/api/projects/${code}/items/export`}
          params={exportParams(meta.data, server, get)}
          disabled={!items.data || rows.length === 0}
        />
      </div>
      <DataTable
        rows={rows}
        columns={meta.data.columns}
        resultCodes={meta.data.result_codes}
        activeKey={openKey}
        onRowClick={(key) => set({ item: key })}
        onOrderChange={onOrderChange}
        sorting={sorting}
        onSortingChange={(s) => set({ sort: s[0] ? `${s[0].desc ? "-" : ""}${s[0].id}` : null }, true)}
        loading={items.isPending}
      />
      {openKey && (
        <Suspense fallback={
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-overlay" role="status">
            <span className="surface px-5 py-3 text-sm text-muted-foreground shadow-lg">그래프 준비 중…</span>
          </div>
        }>
        <JudgmentDialog
          meta={meta.data}
          currentKey={openKey}
          order={order.length ? order : [openKey]}
          canJudge={canJudge}
          queryContext={{ ...server, status: get("status") ?? "unjudged", sort: get("sort") }}
          // 닫을 때(key=null)는 팝업 전용 상태(only_fail)도 한 번에 지운다. 따로 지우면 두 URL 변경이 서로 덮어쓴다
          onNavigate={(key) => set(key ? { item: key } : { item: null, only_fail: null }, true)}
        />
        </Suspense>
      )}
    </PageContainer>
  );
}

/** 엑셀 요청 값: 화면 목록과 같은 조건 (서버 필터 + 판정 상태 + 좁히기 필터 + 검색어 + 정렬).
 *  컬럼은 지금 전부 표시하므로 보내지 않는다(서버 기본값 = 화면 순서). 컬럼 숨기기가 생기면 표시 중인 컬럼을 columns로 보낸다. */
function exportParams(meta: ProjectMeta, server: Record<string, string>, get: (k: string) => string | null) {
  const narrow = meta.filters.filter((f) => !f.server && f.kind === "multi_select").map((f) => [f.name, get(f.name)]);
  return { ...server, ...Object.fromEntries(narrow), status: get("status") ?? "unjudged", q: get("q"), sort: get("sort") };
}
