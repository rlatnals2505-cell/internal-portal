// 공통 탭: 프로젝트 판정 이력. 기간(KST)·단계·결과·판정자·대상으로 찾고, 행을 누르면 판정 화면에서 그 항목 팝업을 연다.
// API: GET /api/projects/{code}/judgments (최신 500건), 엑셀: GET /api/projects/{code}/history/export
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { RotateCcw } from "lucide-react";
import clsx from "clsx";
import PageHeader from "@/components/common/PageHeader";
import ErrorState from "@/components/common/ErrorState";
import StatusBadge from "@/components/common/StatusBadge";
import ExportButton from "@/components/common/ExportButton";
import NotFound from "@/pages/NotFound";
import { formatDateTime } from "@/lib/format";
import { useJudgmentLog, useMeta } from "@/lib/queries";
import { defaultPeriod, useUrlState } from "@/lib/urlState";
import { findProject } from "@/projects/registry";
import type { JudgmentLogRow, ProjectMeta } from "@/lib/types";
import type { ProjectDef } from "@/projects/types";
import PageContainer from "@/components/layout/PageContainer";
import { PageSkeleton, Skeleton } from "@/components/ui/Skeleton";
import { EmptyState } from "@/components/ui/EmptyState";

const ACTION_LABEL: Record<JudgmentLogRow["action"], string> = { create: "신규", update: "수정", revoke: "취소" };
const DEFAULT_DAYS = 30;
const DEFAULT_STAGE = "main";

export default function JudgmentHistory() {
  const { project = "" } = useParams();
  const def = findProject(project);
  if (!def || def.kind === "dashboard") return <NotFound />; // 대시보드형은 판정이 없다
  return <HistoryView code={def.code} itemPath={(stage) => itemPath(def, stage)} />;
}

/** 판정 단계 → 그 단계를 판정하는 탭 (registry의 tab.stage, 없으면 첫 탭) */
function itemPath(def: ProjectDef, stage: string): string {
  const tab = def.tabs.find((t) => t.stage === stage) ?? def.tabs[0];
  return `/p/${def.route}/${tab.path}`;
}

function HistoryView({ code, itemPath }: { code: string; itemPath: (stage: string) => string }) {
  const meta = useMeta(code);
  const { get, set } = useUrlState();
  const d = defaultPeriod(DEFAULT_DAYS);
  const filters: Record<string, string> = Object.fromEntries(
    Object.entries({
      from: get("from") ?? d.from, to: get("to") ?? d.to, stage: get("stage"),
      result_code: get("result_code"), judged_by: get("judged_by"), q: get("q"),
    }).filter((e): e is [string, string] => !!e[1]),
  );
  const log = useJudgmentLog(code, filters);

  if (meta.isError) return <PageContainer><ErrorState error={meta.error} /></PageContainer>;
  if (!meta.data) return <PageContainer><PageSkeleton /></PageContainer>;
  const stages = stageLabels(meta.data);

  return (
    <PageContainer size="full">
      <PageHeader overline="판정 이력" title={meta.data.name}
        aside={log.data && (
          <span>
            <b className="tnum font-semibold text-foreground">{log.data.length}</b>건{log.data.length >= 500 && " (최근 500건까지 표시)"}
          </span>
        )} />

      <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
        <label className="flex flex-col gap-1.5">
          <span className="field-label">판정일</span>
          <span className="flex items-center gap-2">
            <input type="date" aria-label="판정일 시작" className="field tnum" value={filters.from}
              onChange={(e) => set({ from: e.target.value }, true)} />
            <span className="text-muted-foreground">–</span>
            <input type="date" aria-label="판정일 끝" className="field tnum" value={filters.to}
              onChange={(e) => set({ to: e.target.value }, true)} />
          </span>
        </label>
        {stages && (
          <label className="flex flex-col gap-1.5">
            <span className="field-label">단계</span>
            <select className="field min-w-28" value={filters.stage ?? ""}
              onChange={(e) => set({ stage: e.target.value }, true)}>
              <option value="">전체</option>
              {Object.entries(stages).map(([c, l]) => <option key={c} value={c}>{l}</option>)}
            </select>
          </label>
        )}
        <label className="flex flex-col gap-1.5">
          <span className="field-label">결과</span>
          <select className="field min-w-28" value={filters.result_code ?? ""}
            onChange={(e) => set({ result_code: e.target.value }, true)}>
            <option value="">전체</option>
            {meta.data.result_codes.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
          </select>
        </label>
        <TextFilter label="판정자" name="judged_by" value={filters.judged_by} placeholder="이름" onCommit={set} />
        <TextFilter label="대상" name="q" value={filters.q} placeholder="키 값" onCommit={set} />
        <span className="ml-auto flex items-center gap-2">
          <button className="btn border-transparent bg-transparent text-muted-foreground hover:text-foreground"
            onClick={() => set({ from: null, to: null, stage: null, result_code: null, judged_by: null, q: null })}>
            <RotateCcw size={14} strokeWidth={1.5} /> 필터 초기화
          </button>
          {/* 화면은 최신 500건까지, 엑셀은 같은 조건으로 10,000건까지 */}
          <ExportButton path={`/api/projects/${code}/history/export`} params={filters}
            disabled={!log.data || log.data.length === 0} />
        </span>
      </div>

      {log.isError && <ErrorState error={log.error} onRetry={() => void log.refetch()} />}
      {log.data && <LogTable rows={log.data} meta={meta.data} stages={stages} itemPath={itemPath} />}
      {log.isPending && <Skeleton className="h-64" />}
    </PageContainer>
  );
}

/** 글자 입력 필터: 입력할 때마다 조회하지 않고 Enter·포커스 이동 때 URL에 반영한다. */
function TextFilter({ label, name, value, placeholder, onCommit }: {
  label: string; name: string; value: string | undefined; placeholder: string;
  onCommit: (patch: Record<string, string | null>, replace?: boolean) => void;
}) {
  const [draft, setDraft] = useState(value ?? "");
  const [synced, setSynced] = useState(value);
  if (synced !== value) { // URL이 바뀌면(필터 초기화 등) 입력칸도 맞춘다
    setSynced(value);
    setDraft(value ?? "");
  }
  const commit = () => { if (draft !== (value ?? "")) onCommit({ [name]: draft.trim() || null }, true); };
  return (
    <label className="flex flex-col gap-1.5">
      <span className="field-label">{label}</span>
      <input className="field w-40" value={draft} placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} />
    </label>
  );
}

/** 판정 단계가 있는 프로젝트면 단계 코드 → 이름, 없으면 null ('단계' 필터·컬럼을 숨긴다) */
function stageLabels(meta: ProjectMeta): Record<string, string> | null {
  if (!meta.stages?.length) return null;
  return { [DEFAULT_STAGE]: meta.default_stage_label ?? "기본", ...Object.fromEntries(meta.stages.map((s) => [s.code, s.label])) };
}

function LogTable({ rows, meta, stages, itemPath }: {
  rows: JudgmentLogRow[]; meta: ProjectMeta; stages: Record<string, string> | null; itemPath: (stage: string) => string;
}) {
  const label = (f: string) => meta.columns.find((c) => c.name === f)?.label ?? f;
  const target = (r: JudgmentLogRow) => meta.target_key_fields.map((f) => `${label(f)} ${String(r.attrs[f] ?? "")}`).join(" · ");
  if (!rows.length) {
    return <div className="surface"><EmptyState title="조건에 맞는 판정 이력이 없습니다." /></div>;
  }
  // 머리와 값의 정렬을 한 곳에서 정한다: 날짜·글자 = 왼쪽, 판정 = 가운데, 숫자(버전) = 오른쪽
  const fit = "w-px whitespace-nowrap";
  return (
    <div className="surface overflow-auto">
      <table className="data-table">
        <thead className="sticky top-0 z-10">
          <tr>
            <th className={fit}>판정일시</th>
            {stages && <th className={fit}>단계</th>}
            <th className={fit}>대상</th>
            <th className={fit}>구분</th>
            <th className={clsx(fit, "center")}>결과</th>
            <th className={fit}>판정자</th>
            <th>코멘트</th>
            <th className={clsx(fit, "num")}>버전</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.target_key}#${r.version}`} className="hover:bg-muted/70">
              <td className={clsx(fit, "tnum")}>{formatDateTime(r.judged_at)}</td>
              {stages && <td className={clsx(fit, "text-muted-foreground")}>{stages[r.stage] ?? r.stage}</td>}
              <td className={fit}>
                <Link className="font-medium text-primary underline decoration-border underline-offset-4 hover:decoration-primary"
                  title="판정 화면에서 열기" to={`${itemPath(r.stage)}?status=all&item=${encodeURIComponent(r.target_key)}`}>
                  {target(r)}
                </Link>
              </td>
              <td className={clsx(fit, "text-muted-foreground")}>{ACTION_LABEL[r.action]}</td>
              <td className={clsx(fit, "center")}>
                {r.action === "revoke" ? <span className="text-muted-foreground">-</span> : <StatusBadge code={r.result_code} codes={meta.result_codes} />}
              </td>
              <td className={fit}>{r.judged_by_name}</td>
              <td className="max-w-0 truncate text-muted-foreground" title={r.comment ?? ""}>{r.comment}</td>
              <td className={clsx(fit, "num")}>{r.version}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
