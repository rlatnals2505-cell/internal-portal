// 포털 관리자 전용 화면 (/admin). 메뉴는 관리자에게만 보이고, API(/api/admin)도 관리자만 호출할 수 있다.
// - 운영 현황: 커넥터 상태, 배치 실패, 사용량
// - 사용자: 관리자 지정, 사용 중지, 강제 로그아웃
// - 프로젝트: 멤버·담당자·대기 요청·최근 배치 한눈에
// - 감사 로그: 로그인, 권한 변경 등 누가 언제 무엇을 했는지
import { StatGroup, StatTile } from "@/components/common/StatTile";
import { lazy, Suspense, useMemo, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { LogOut, Search, Lock } from "lucide-react";
import clsx from "clsx";
import ErrorState from "@/components/common/ErrorState";
import PageHeader from "@/components/common/PageHeader";
import NotFound from "@/pages/NotFound";
import { formatDateTime } from "@/lib/format";
import {
  useAdminBatchRuns, useAdminProjects, useAdminUsage, useAdminUserActions, useAdminUsers, useAuditLogs,
  useConnectorHealth, useMe, useVocs,
} from "@/lib/queries";
import { useUrlState } from "@/lib/urlState";
import { findByCode } from "@/projects/registry";
import type { AdminUsage, Role } from "@/lib/types";
import { ADMIN_TABS } from "@/pages/admin/tabs";
import { AdminNotices } from "@/pages/admin/AdminBoard";
import PageContainer from "@/components/layout/PageContainer";
import { PageSkeleton, Skeleton } from "@/components/ui/Skeleton";
import { EmptyState } from "@/components/ui/EmptyState";

const ChartCard = lazy(() => import("@/components/common/ChartCard"));


const ROLE_LABEL: Record<Role, string> = { viewer: "조회", judge: "판정", manager: "담당자" };
const BATCH_LABEL: Record<string, string> = {
  waiting: "대기", queued: "대기", running: "실행 중", success: "성공", failed: "실패", skipped: "건너뜀",
};
const ACTION_LABEL: Record<string, string> = {
  login: "로그인", admin_set: "관리자 권한 변경", active_set: "사용 여부 변경", force_logout: "강제 로그아웃",
  access_approved: "권한 요청 승인", access_rejected: "권한 요청 거절", role_set: "멤버 역할 변경",
  member_remove: "멤버 제거", batch_rerun: "배치 재실행",
  notice_create: "공지 게시", notice_update: "공지 수정", notice_delete: "공지 내림", voc_update: "VOC 답변·상태 변경",
  export_items: "엑셀 내려받기 (판정 대상)", export_history: "엑셀 내려받기 (판정 이력)",
};
const nf = new Intl.NumberFormat("ko-KR");
const projectName = (code: string | null) => (code ? findByCode(code)?.label ?? code : "공통");

export default function AdminPage() {
  const { tab = "" } = useParams();
  const me = useMe();
  if (!me.data) return <PageContainer><PageSkeleton /></PageContainer>;
  if (!me.data.is_admin) {
    return <PageContainer><EmptyState title="관리 화면은 포털 관리자만 볼 수 있습니다." icon={Lock} /></PageContainer>;
  }
  const t = ADMIN_TABS.find((x) => x.path === tab);
  if (!t) return <NotFound />;
  return (
    <PageContainer gap="lg">
      <PageHeader overline="관리자" title={t.label} description={DESCRIPTION[t.path]} />
      {t.path === "" && <Overview />}
      {t.path === "users" && <Users />}
      {t.path === "projects" && <Projects />}
      {t.path === "notices" && <AdminNotices />}
      {t.path === "audit" && <Audit />}
    </PageContainer>
  );
}

const DESCRIPTION: Record<string, string> = {
  "": "데이터 연결, 배치, 사용량을 한 화면에서 확인합니다.",
  users: "포털 관리자 지정, 사용 중지, 강제 로그아웃. 프로젝트 역할은 각 프로젝트의 설정 탭에서 담당자가 관리합니다.",
  projects: "프로젝트별 멤버, 담당자, 처리하지 않은 권한 요청, 최근 배치 상태입니다.",
  notices: "홈 화면에 보이는 공지입니다. 고정한 공지는 맨 위에 나옵니다.",
  audit: "로그인과 권한 변경 기록입니다. 판정 기록은 각 프로젝트의 판정 이력 탭에서 봅니다.",
};

function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-end justify-between gap-4">
        <h2 className="text-lg font-medium tracking-[-0.01em]">{title}</h2>
        {aside && <div className="text-sm text-muted-foreground">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

const Dot = ({ tone }: { tone: "ok" | "bad" | "idle" }) => (
  <span aria-hidden className={clsx("inline-block size-2 shrink-0 rounded-full",
    tone === "ok" && "bg-primary", tone === "bad" && "bg-danger", tone === "idle" && "border border-muted-foreground")} />
);

const Empty = ({ children }: { children: ReactNode }) => (
  <div className="surface"><EmptyState title={children} /></div>
);

// ---------------------------------------------------------------- 운영 현황
function Kpi({ label, value, sub, alert }: { label: string; value: ReactNode; sub?: ReactNode; alert?: boolean }) {
  return <StatTile label={label} value={value} sub={sub} tone={alert ? "danger" : undefined} />;
}

function Overview() {
  const users = useAdminUsers();
  const projects = useAdminProjects();
  const conn = useConnectorHealth();
  const [failedOnly, setFailedOnly] = useState(false);
  const runs = useAdminBatchRuns(failedOnly ? "failed" : undefined);
  const usage = useAdminUsage(30);
  const vocs = useVocs();

  const dayAgo = Date.now() - 24 * 3_600_000;
  const failed24 = (runs.data ?? []).filter((r) => r.status === "failed" && Date.parse(r.started_at) > dayAgo).length;
  const active = (users.data ?? []).filter((u) => u.is_active);
  const today = (users.data ?? []).filter((u) => u.last_login_at && Date.parse(u.last_login_at) > dayAgo).length;
  const pending = (projects.data ?? []).reduce((n, p) => n + p.pending_requests, 0);
  const connBad = (conn.data ?? []).filter((c) => !c.ok).length;
  const vocOpen = (vocs.data ?? []).filter((v) => v.status === "open").length;

  return (
    <>
      <StatGroup label="운영 현황" min={170}>
        <Kpi label="사용자" value={users.data ? active.length : "-"}
          sub={users.data && `전체 ${users.data.length}명 · 관리자 ${users.data.filter((u) => u.is_admin).length}명`} />
        <Kpi label="24시간 내 접속" value={users.data ? today : "-"} sub="최근 로그인 기준" />
        <Kpi label="대기 중인 권한 요청" value={projects.data ? pending : "-"} sub="프로젝트 담당자가 처리" />
        <Kpi label="답변 대기 VOC" value={vocs.data ? <Link to="/voc?status=open" className="hover:text-primary">{vocOpen}</Link> : "-"}
          sub="접수 상태" />
        <Kpi label="24시간 내 배치 실패" value={runs.data ? failed24 : "-"} alert={failed24 > 0} />
        <Kpi label="데이터 연결 이상" value={conn.data ? connBad : "-"} alert={connBad > 0}
          sub={conn.data && `연결 ${conn.data.length}개 중`} />
      </StatGroup>

      <Section title="데이터 연결" aside="1분마다 갱신">
        {conn.isError && <ErrorState error={conn.error} onRetry={() => void conn.refetch()} />}
        {conn.data && (
          <ul className="surface grid divide-y divide-border md:grid-cols-3 md:divide-x md:divide-y-0">
            {conn.data.map((c) => (
              <li key={c.source} className="flex items-center gap-3 px-6 py-5">
                <Dot tone={c.ok ? "ok" : "bad"} />
                <span className="font-medium">{c.source}</span>
                <span className={clsx("ml-auto text-sm", c.ok ? "text-muted-foreground" : "font-medium text-danger")}>
                  {c.ok ? "정상" : `이상 · ${c.reason ?? "원인 미상"}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="최근 배치 실행" aside={
        <label className="flex cursor-pointer items-center gap-2">
          <input type="checkbox" className="accent-primary" checked={failedOnly} onChange={(e) => setFailedOnly(e.target.checked)} />
          실패만 보기
        </label>
      }>
        {runs.isError && <ErrorState error={runs.error} onRetry={() => void runs.refetch()} />}
        {runs.data?.length === 0 && <Empty>{failedOnly ? "실패한 배치가 없습니다." : "배치 실행 기록이 없습니다."}</Empty>}
        {!!runs.data?.length && (
          <div className="surface max-h-[420px] overflow-auto">
            <table className="data-table">
              <thead className="sticky top-0 z-10">
                <tr>
                  <th className="w-px whitespace-nowrap">시작</th><th className="w-px whitespace-nowrap">프로젝트</th>
                  <th className="w-px whitespace-nowrap">작업</th><th className="center w-px whitespace-nowrap">상태</th>
                  <th className="num w-px whitespace-nowrap">소요</th><th className="num w-px whitespace-nowrap">행 수</th>
                  <th>오류</th>
                </tr>
              </thead>
              <tbody>
                {runs.data.map((r) => (
                  <tr key={r.id} className="hover:bg-muted/70">
                    <td className="tnum whitespace-nowrap">{formatDateTime(r.started_at)}</td>
                    <td className="whitespace-nowrap">{projectName(r.project)}</td>
                    <td className="font-mono text-xs whitespace-nowrap">{r.job}</td>
                    <td className="center whitespace-nowrap">
                      <span className={clsx("inline-flex items-center gap-1.5", r.status === "failed" && "font-medium text-danger")}>
                        <Dot tone={r.status === "failed" ? "bad" : r.status === "success" ? "ok" : "idle"} />
                        {BATCH_LABEL[r.status] ?? r.status}
                      </span>
                    </td>
                    <td className="num whitespace-nowrap">
                      {r.finished_at ? `${Math.round((Date.parse(r.finished_at) - Date.parse(r.started_at)) / 1000)}초` : ""}
                    </td>
                    <td className="num whitespace-nowrap">{r.rows != null ? nf.format(r.rows) : ""}</td>
                    <td className="max-w-0 truncate text-muted-foreground" title={r.error ?? ""}>{r.error}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section title="사용량 (최근 30일)">
        {usage.isError && <ErrorState error={usage.error} onRetry={() => void usage.refetch()} />}
        {usage.data && <UsageView rows={usage.data} />}
      </Section>
    </>
  );
}

function UsageView({ rows }: { rows: AdminUsage[] }) {
  const { chart, data, perProject } = useMemo(() => {
    const sorted = [...rows].sort((a, b) => a.day.localeCompare(b.day));
    const per = new Map<string, { users: number; requests: number; judgments: number; errors: number; p95: number[] }>();
    for (const r of rows) {
      const p = per.get(r.project) ?? { users: 0, requests: 0, judgments: 0, errors: 0, p95: [] };
      p.users = Math.max(p.users, r.active_users);
      p.requests += r.requests;
      p.judgments += r.judgments;
      p.errors += r.errors;
      if (r.p95_ms != null) p.p95.push(r.p95_ms);
      per.set(r.project, p);
    }
    return {
      chart: {
        id: "admin-usage", title: "일별 활성 사용자", kind: "line" as const, group: null, x: "day", y: "active_users",
        x_label: "", y_label: "명", data_ref: null, figure: null,
      },
      data: {
        day: sorted.map((r) => r.day), active_users: sorted.map((r) => r.active_users),
        project: sorted.map((r) => projectName(r.project)),
      },
      perProject: [...per.entries()],
    };
  }, [rows]);
  if (!rows.length) return <Empty>사용량 기록이 없습니다.</Empty>;
  const median = (v: number[]) => (v.length ? [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] : null);
  return (
    <div className="grid gap-4 xl:grid-cols-[3fr_2fr]">
      <Suspense fallback={<div className="surface h-[300px]" />}>
        <ChartCard chart={chart} data={data} height={260} colorBy="project" />
      </Suspense>
      <div className="surface overflow-auto">
        <table className="data-table">
          <thead>
            <tr>
              <th>프로젝트</th><th className="num">최대 일 사용자</th><th className="num">요청</th>
              <th className="num">판정</th><th className="num">응답 p95</th><th className="num">오류</th>
            </tr>
          </thead>
          <tbody>
            {perProject.map(([code, p]) => (
              <tr key={code}>
                <td className="font-medium">{projectName(code)}</td>
                <td className="num">{nf.format(p.users)}</td>
                <td className="num">{nf.format(p.requests)}</td>
                <td className="num">{nf.format(p.judgments)}</td>
                <td className="num">{median(p.p95) != null ? `${nf.format(median(p.p95)!)}ms` : ""}</td>
                <td className={clsx("num", p.errors > 0 && "font-medium text-danger")}>{nf.format(p.errors)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="px-4 py-2 text-xs text-muted-foreground">응답 p95는 일별 값의 중앙값입니다.</p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- 사용자
function Users() {
  const me = useMe();
  const list = useAdminUsers();
  const { setAdmin, setActive, logout } = useAdminUserActions();
  const { get, set } = useUrlState();
  const q = get("q") ?? "";
  const show = get("show") ?? "all"; // all | admin | inactive
  const [draft, setDraft] = useState(q);
  const busy = setAdmin.isPending || setActive.isPending || logout.isPending;
  const err = setAdmin.error ?? setActive.error ?? logout.error;

  const rows = (list.data ?? []).filter((u) => {
    if (show === "admin" && !u.is_admin) return false;
    if (show === "inactive" && u.is_active) return false;
    const s = q.trim();
    return !s || u.name.includes(s) || u.emp_no.includes(s) || (u.dept ?? "").includes(s);
  });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <label className="relative">
          <Search size={14} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input className="field w-64 pl-8" placeholder="이름, 사번, 부서" aria-label="사용자 찾기" value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => set({ q: draft.trim() || null }, true)}
            onKeyDown={(e) => e.key === "Enter" && set({ q: draft.trim() || null }, true)} />
        </label>
        <div className="flex items-center gap-1 text-sm" role="group" aria-label="보기">
          {([["all", "전체"], ["admin", "관리자"], ["inactive", "사용 중지"]] as const).map(([v, l]) => (
            <button key={v} aria-pressed={show === v}
              className={clsx("rounded-md px-3 py-1.5", show === v ? "bg-primary-subtle font-medium text-foreground" : "text-muted-foreground hover:text-foreground")}
              onClick={() => set({ show: v === "all" ? null : v }, true)}>{l}</button>
          ))}
        </div>
        {list.data && <span className="ml-auto text-sm text-muted-foreground"><b className="tnum font-semibold text-foreground">{rows.length}</b>명</span>}
      </div>
      {list.isError && <ErrorState error={list.error} onRetry={() => void list.refetch()} />}
      {err && <ErrorState error={err} />}
      {list.data && !rows.length && <Empty>조건에 맞는 사용자가 없습니다.</Empty>}
      {!!rows.length && (
        <div className="surface overflow-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th className="w-px whitespace-nowrap">이름</th><th className="w-px whitespace-nowrap">사번</th>
                <th className="w-px whitespace-nowrap">부서</th><th>프로젝트 역할</th>
                <th className="w-px whitespace-nowrap">최근 로그인</th><th className="center w-px whitespace-nowrap">관리자</th>
                <th className="center w-px whitespace-nowrap">상태</th><th className="w-px" />
              </tr>
            </thead>
            <tbody>
              {rows.map((u) => {
                const self = u.emp_no === me.data?.emp_no;
                return (
                  <tr key={u.emp_no} className={clsx("hover:bg-muted/70", !u.is_active && "text-muted-foreground")}>
                    <td className="font-medium whitespace-nowrap">{u.name}{self && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(나)</span>}</td>
                    <td className="tnum whitespace-nowrap">{u.emp_no}</td>
                    <td className="whitespace-nowrap">{u.dept}</td>
                    <td>
                      {Object.keys(u.roles).length === 0 ? <span className="text-muted-foreground">-</span> : (
                        <span className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
                          {Object.entries(u.roles).map(([code, role]) => (
                            <span key={code}>{projectName(code)} <span className="text-muted-foreground">· {ROLE_LABEL[role]}</span></span>
                          ))}
                        </span>
                      )}
                    </td>
                    <td className="tnum whitespace-nowrap">{u.last_login_at ? formatDateTime(u.last_login_at) : <span className="text-muted-foreground">없음</span>}</td>
                    <td className="center">
                      <input type="checkbox" className="size-4 accent-primary align-middle" checked={u.is_admin}
                        disabled={self || busy} aria-label={`${u.name} 관리자`}
                        title={self ? "자기 자신의 관리자 권한은 바꿀 수 없습니다" : undefined}
                        onChange={(e) => {
                          const v = e.target.checked;
                          if (window.confirm(`${u.name}님을 포털 관리자${v ? "로 지정" : "에서 해제"}할까요?`)) setAdmin.mutate({ empNo: u.emp_no, value: v });
                        }} />
                    </td>
                    <td className="center whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5"><Dot tone={u.is_active ? "ok" : "idle"} />{u.is_active ? "사용" : "중지"}</span>
                    </td>
                    <td className="whitespace-nowrap text-right">
                      <button className="btn btn-sm mr-1" disabled={self || busy}
                        onClick={() => window.confirm(u.is_active
                          ? `${u.name}님의 사용을 중지할까요? 바로 로그아웃되고 다시 로그인할 수 없습니다.`
                          : `${u.name}님을 다시 사용하게 할까요?`) && setActive.mutate({ empNo: u.emp_no, value: !u.is_active })}>
                        {u.is_active ? "사용 중지" : "다시 사용"}
                      </button>
                      <button className="btn btn-sm" disabled={self || busy || !u.is_active} title="세션을 끊어 다시 로그인하게 합니다"
                        onClick={() => window.confirm(`${u.name}님을 로그아웃시킬까요?`) && logout.mutate(u.emp_no)}>
                        <LogOut size={12} /> 로그아웃
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- 프로젝트
function Projects() {
  const list = useAdminProjects();
  if (list.isError) return <ErrorState error={list.error} onRetry={() => void list.refetch()} />;
  if (!list.data) return <Skeleton className="h-48" />;
  return (
    <div className="surface overflow-auto">
      <table className="data-table">
        <thead>
          <tr>
            <th className="w-px whitespace-nowrap">프로젝트</th><th className="w-px whitespace-nowrap">분류</th>
            <th className="w-px whitespace-nowrap">갱신</th><th className="num w-px whitespace-nowrap">멤버</th>
            <th>담당자</th><th className="num w-px whitespace-nowrap">대기 요청</th>
            <th className="w-px whitespace-nowrap">최근 배치</th><th className="w-px" />
          </tr>
        </thead>
        <tbody>
          {list.data.map((p) => {
            const def = findByCode(p.code);
            return (
              <tr key={p.code} className="hover:bg-muted/70">
                <td className="whitespace-nowrap">
                  <span className="font-medium">{p.name}</span>
                  <span className="ml-2 font-mono text-xs text-muted-foreground">{p.code}</span>
                </td>
                <td className="whitespace-nowrap">{p.category}</td>
                <td className="whitespace-nowrap">{p.refresh_mode === "realtime" ? "실시간" : "일 배치"}</td>
                <td className="num">{p.members}</td>
                <td>{p.managers.length ? p.managers.join(", ") : <span className="font-medium text-danger">담당자 없음</span>}</td>
                <td className={clsx("num", p.pending_requests > 0 && "font-semibold")}>{p.pending_requests}</td>
                <td className="whitespace-nowrap">
                  {p.last_batch_status ? (
                    <span className={clsx("inline-flex items-center gap-1.5", p.last_batch_status === "failed" && "font-medium text-danger")}>
                      <Dot tone={p.last_batch_status === "failed" ? "bad" : "ok"} />
                      {BATCH_LABEL[p.last_batch_status] ?? p.last_batch_status}
                      <span className="tnum text-muted-foreground">{formatDateTime(p.last_batch_at)}</span>
                    </span>
                  ) : <span className="text-muted-foreground">배치 없음</span>}
                </td>
                <td className="whitespace-nowrap text-right">
                  {def ? (
                    <Link className="btn btn-sm" to={`/p/${def.route}/settings`}>설정</Link>
                  ) : <span className="text-xs text-muted-foreground">화면 미등록</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------- 감사 로그
function describe(target: Record<string, unknown> | null, detail: Record<string, unknown> | null): string {
  const parts: string[] = [];
  if (target?.project) parts.push(projectName(String(target.project)));
  if (target?.emp_no) parts.push(`대상 ${String(target.emp_no)}`);
  for (const [k, v] of Object.entries(detail ?? {})) {
    if (k === "is_admin") parts.push(v ? "관리자 지정" : "관리자 해제");
    else if (k === "is_active") parts.push(v ? "사용" : "사용 중지");
    else if (k === "role") parts.push(`역할 ${ROLE_LABEL[v as Role] ?? String(v)}`);
    else parts.push(`${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`);
  }
  return parts.join(" · ");
}

function Audit() {
  const { get, set } = useUrlState();
  const filters: Record<string, string> = Object.fromEntries(
    Object.entries({ action: get("action"), emp_no: get("emp_no") }).filter((e): e is [string, string] => !!e[1]),
  );
  const log = useAuditLogs(filters);
  const [emp, setEmp] = useState(filters.emp_no ?? "");
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
        <label className="flex flex-col gap-1.5">
          <span className="field-label">동작</span>
          <select className="field min-w-44" value={filters.action ?? ""} onChange={(e) => set({ action: e.target.value || null }, true)}>
            <option value="">전체</option>
            {Object.entries(ACTION_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="field-label">한 사람 (사번)</span>
          <input className="field tnum w-40" value={emp} placeholder="예: 100002" onChange={(e) => setEmp(e.target.value)}
            onBlur={() => set({ emp_no: emp.trim() || null }, true)}
            onKeyDown={(e) => e.key === "Enter" && set({ emp_no: emp.trim() || null }, true)} />
        </label>
        {log.data && <span className="ml-auto text-sm text-muted-foreground"><b className="tnum font-semibold text-foreground">{log.data.length}</b>건 (최근 300건까지)</span>}
      </div>
      {log.isError && <ErrorState error={log.error} onRetry={() => void log.refetch()} />}
      {log.data?.length === 0 && <Empty>조건에 맞는 기록이 없습니다.</Empty>}
      {!!log.data?.length && (
        <div className="surface overflow-auto">
          <table className="data-table">
            <thead className="sticky top-0 z-10">
              <tr>
                <th className="w-px whitespace-nowrap">일시</th><th className="w-px whitespace-nowrap">사용자</th>
                <th className="w-px whitespace-nowrap">동작</th><th>내용</th>
              </tr>
            </thead>
            <tbody>
              {log.data.map((a) => (
                <tr key={a.id} className="hover:bg-muted/70">
                  <td className="tnum whitespace-nowrap">{formatDateTime(a.ts)}</td>
                  <td className="whitespace-nowrap">
                    {a.actor_name ?? "시스템"} {a.actor_emp_no && <span className="tnum text-muted-foreground">{a.actor_emp_no}</span>}
                  </td>
                  <td className={clsx("whitespace-nowrap", a.action !== "login" && "font-medium")}>{ACTION_LABEL[a.action] ?? a.action}</td>
                  <td className="text-muted-foreground">{describe(a.target, a.detail)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
