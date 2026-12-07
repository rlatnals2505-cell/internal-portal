// 공통 탭(manager 전용): 권한 요청 승인, 멤버 역할 관리, 배치 상태·재실행.
// API: 승인(decide)·재실행(rerun)은 백엔드에 있고, 목록 조회·멤버 변경은 미구현 (계약 제안: docs/ui-preview.md)
import { useState, type ReactNode } from "react";
import { useParams } from "react-router-dom";
import { Check, Play, Trash2, X, Lock } from "lucide-react";
import clsx from "clsx";
import ErrorState from "@/components/common/ErrorState";
import PageHeader from "@/components/common/PageHeader";
import NotFound from "@/pages/NotFound";
import { formatDateTime } from "@/lib/format";
import { useAccessRequests, useBatches, useMe, useMembers, useProjectAdmin } from "@/lib/queries";
import { findProject } from "@/projects/registry";
import type { BatchRun, Role } from "@/lib/types";
import PageContainer from "@/components/layout/PageContainer";
import { PageSkeleton } from "@/components/ui/Skeleton";
import { EmptyState } from "@/components/ui/EmptyState";

const ROLE_LABEL: Record<Role, string> = { viewer: "조회", judge: "판정", manager: "담당자" };

export default function ProjectSettings() {
  const { project = "" } = useParams();
  const def = findProject(project);
  const me = useMe();
  if (!def) return <NotFound />;
  if (!me.data) return <PageContainer><PageSkeleton /></PageContainer>;
  const role = me.data.is_admin ? "manager" : me.data.roles[def.code];
  if (role !== "manager") {
    return <PageContainer><EmptyState title="설정은 이 프로젝트의 담당자만 볼 수 있습니다." icon={Lock} /></PageContainer>;
  }
  return (
    <PageContainer gap="lg">
      <PageHeader overline="설정" title={def.label} description="권한 요청, 멤버 역할, 배치 실행을 관리합니다. 담당자만 볼 수 있습니다." />
      <AccessRequests code={def.code} />
      <Members code={def.code} roles={def.kind === "dashboard" ? ["viewer", "manager"] : ["viewer", "judge", "manager"]} />
      <Batches code={def.code} />
    </PageContainer>
  );
}

function Section({ title, children, note }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4">
      <div>
        <h2 className="text-lg font-medium tracking-[-0.01em]">{title}</h2>
        {note && <p className="mt-1 text-sm text-muted-foreground">{note}</p>}
      </div>
      {children}
    </section>
  );
}

const th = "";
const td = "";
const btn = "btn btn-sm";

function AccessRequests({ code }: { code: string }) {
  const list = useAccessRequests(code);
  const { decide } = useProjectAdmin(code);
  return (
    <Section title="권한 요청" note="승인하면 요청한 역할로 멤버에 추가됩니다.">
      {list.isError && <ErrorState error={list.error} onRetry={() => void list.refetch()} />}
      {decide.isError && <ErrorState error={decide.error} />}
      {list.data?.length === 0 && <div className="surface"><EmptyState title="대기 중인 요청이 없습니다." /></div>}
      {!!list.data?.length && (
        <div className="surface overflow-auto"><table className="data-table">
          <thead>
            <tr><th className={th}>요청일시</th><th className={th}>요청자</th><th className={th}>부서</th>
              <th className={th}>요청 권한</th><th className={th}>사유</th><th className={th} /></tr>
          </thead>
          <tbody>
            {list.data.map((r) => (
              <tr key={r.id} className="hover:bg-muted/70">
                <td className={clsx(td, "tnum whitespace-nowrap")}>{formatDateTime(r.requested_at)}</td>
                <td className={td}>{r.name} <span className="text-muted-foreground">({r.emp_no})</span></td>
                <td className={td}>{r.dept}</td>
                <td className={td}>{ROLE_LABEL[r.requested_role]}</td>
                <td className={clsx(td, "text-muted-foreground")}>{r.reason}</td>
                <td className={clsx(td, "whitespace-nowrap text-right")}>
                  <button className={clsx(btn, "mr-1")} disabled={decide.isPending}
                    onClick={() => decide.mutate({ id: r.id, decision: "approved" })}><Check size={12} /> 승인</button>
                  <button className={btn} disabled={decide.isPending}
                    onClick={() => decide.mutate({ id: r.id, decision: "rejected" })}><X size={12} /> 거절</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </Section>
  );
}

/** roles: 고를 수 있는 역할. 대시보드형은 판정이 없어 '판정' 역할이 없다. */
function Members({ code, roles }: { code: string; roles: Role[] }) {
  const list = useMembers(code);
  const { setRole, remove } = useProjectAdmin(code);
  return (
    <Section title="멤버" note="조회: 목록·그래프 보기 / 판정: 판정 저장 / 담당자: 이 설정 화면">
      {list.isError && <ErrorState error={list.error} onRetry={() => void list.refetch()} />}
      {(setRole.isError || remove.isError) && <ErrorState error={setRole.error ?? remove.error} />}
      {list.data && (
        <div className="surface overflow-auto"><table className="data-table">
          <thead>
            <tr><th className={th}>사번</th><th className={th}>이름</th><th className={th}>부서</th>
              <th className={th}>역할</th><th className={th}>추가일</th><th className={th} /></tr>
          </thead>
          <tbody>
            {list.data.map((m) => (
              <tr key={m.emp_no} className="hover:bg-muted/70">
                <td className={clsx(td, "tnum")}>{m.emp_no}</td>
                <td className={td}>{m.name}</td>
                <td className={td}>{m.dept}</td>
                <td className={td}>
                  <select className="field h-8" value={m.role}
                    aria-label={`${m.name} 역할`} disabled={setRole.isPending}
                    onChange={(e) => setRole.mutate({ empNo: m.emp_no, role: e.target.value as Role })}>
                    {[...new Set([...roles, m.role])].map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                  </select>
                </td>
                <td className={clsx(td, "tnum")}>{formatDateTime(m.added_at).slice(0, 10)}</td>
                <td className={clsx(td, "text-right")}>
                  <button className={btn} disabled={remove.isPending} aria-label={`${m.name} 제거`}
                    onClick={() => window.confirm(`${m.name}님을 멤버에서 제거할까요?`) && remove.mutate(m.emp_no)}>
                    <Trash2 size={12} /> 제거
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </Section>
  );
}

const STATUS_LABEL: Record<BatchRun["status"], string> = {
  queued: "대기", running: "실행 중", success: "성공", failed: "실패", skipped: "건너뜀",
};

function Batches({ code }: { code: string }) {
  const list = useBatches(code);
  const { rerun } = useProjectAdmin(code);
  const [range, setRange] = useState<Record<string, { from: string; to: string }>>({});
  return (
    <Section title="배치" note="재실행 기간을 비우면 기본 범위로 실행합니다. 요청은 30초 안에 worker가 가져갑니다.">
      {list.isError && <ErrorState error={list.error} onRetry={() => void list.refetch()} />}
      {rerun.isError && <ErrorState error={rerun.error} />}
      {list.data && (
        <div className="surface overflow-auto"><table className="data-table">
          <thead>
            <tr><th className={th}>작업</th><th className={th}>일정(cron, KST)</th><th className={th}>최근 상태</th>
              <th className={th}>시작</th><th className={th}>종료</th><th className={th}>요청자</th><th className={th}>재실행</th></tr>
          </thead>
          <tbody>
            {list.data.map((j) => {
              const r = range[j.job] ?? { from: "", to: "" };
              const busy = j.last_run?.status === "queued" || j.last_run?.status === "running";
              return (
                <tr key={j.job} className="hover:bg-muted/70">
                  <td className={clsx(td, "font-medium")}>{j.job}</td>
                  <td className={clsx(td, "font-mono text-xs")}>{j.cron}</td>
                  <td className={clsx(td, j.last_run?.status === "failed" && "text-danger")} title={j.last_run?.error ?? ""}>
                    {j.last_run ? STATUS_LABEL[j.last_run.status] : "실행 기록 없음"}
                  </td>
                  <td className={clsx(td, "tnum whitespace-nowrap")}>{formatDateTime(j.last_run?.started_at)}</td>
                  <td className={clsx(td, "tnum whitespace-nowrap")}>{formatDateTime(j.last_run?.finished_at)}</td>
                  <td className={td}>{j.last_run?.triggered_by ?? (j.last_run ? "일정" : "")}</td>
                  <td className={clsx(td, "whitespace-nowrap")}>
                    <input type="date" aria-label="재실행 시작일" className="field tnum h-8"
                      value={r.from} onChange={(e) => setRange({ ...range, [j.job]: { ...r, from: e.target.value } })} />
                    {" ~ "}
                    <input type="date" aria-label="재실행 종료일" className="field tnum h-8"
                      value={r.to} onChange={(e) => setRange({ ...range, [j.job]: { ...r, to: e.target.value } })} />
                    <button className={clsx(btn, "ml-2")} disabled={busy || rerun.isPending}
                      onClick={() => rerun.mutate({ job: j.job, date_from: r.from || undefined, date_to: r.to || undefined })}>
                      <Play size={12} /> {busy ? "진행 중" : "재실행"}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
      )}
    </Section>
  );
}
