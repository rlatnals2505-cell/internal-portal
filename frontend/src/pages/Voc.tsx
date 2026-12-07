// VOC 화면 두 가지. 데이터는 메뉴(프로젝트)마다 쌓이고, 화면에서 모아 본다. API: app/core/board.py
// - 메뉴 묶음 VOC (/p/:project/voc): 그 메뉴가 속한 묶음(예: 지수 관리)의 VOC를 한곳에서. 올릴 때 메뉴를 고른다.
// - 전체 VOC (/voc, 상단바 오른쪽): 권한 있는 모든 프로젝트의 VOC. 관리자는 전부.
// 상태·메뉴 필터와 펼친 항목은 URL(status, menu, group, voc)에 둔다.
import { useState } from "react";
import { useParams } from "react-router-dom";
import { ChevronDown, MessageSquarePlus, Lock } from "lucide-react";
import clsx from "clsx";
import ErrorState from "@/components/common/ErrorState";
import PageHeader from "@/components/common/PageHeader";
import VocStatusBadge from "@/components/common/VocStatusBadge";
import NotFound from "@/pages/NotFound";
import { formatDateTime } from "@/lib/format";
import { VOC_CATEGORY, VOC_STATUS } from "@/lib/labels";
import { useMe, useProjects, useVocActions, useVocs } from "@/lib/queries";
import { useUrlState } from "@/lib/urlState";
import { accessibleDefs, findByCode, findProject, navGroups } from "@/projects/registry";
import type { ProjectDef } from "@/projects/types";
import type { Me, Voc, VocCategory, VocStatus } from "@/lib/types";
import PageContainer from "@/components/layout/PageContainer";
import { PageSkeleton, Skeleton } from "@/components/ui/Skeleton";
import { EmptyState } from "@/components/ui/EmptyState";

/** 메뉴 묶음 VOC. 묶음이 없는 프로젝트(변경점 관리)는 그 프로젝트 하나. */
export default function ProjectVoc() {
  const { project = "" } = useParams();
  const def = findProject(project);
  const me = useMe();
  const list = useProjects();
  if (!def) return <NotFound />;
  if (!me.data || !list.data) return <PageContainer><PageSkeleton /></PageContainer>;
  if (!me.data.is_admin && !me.data.roles[def.code]) {
    return <PageContainer><EmptyState title="이 메뉴의 멤버만 VOC를 볼 수 있습니다." icon={Lock} /></PageContainer>;
  }
  const menus = def.group ? accessibleDefs(list.data).filter((d) => d.group === def.group) : [def];
  const title = def.group ?? def.label;
  return (
    <VocBoard me={me.data} defs={menus} defaultCode={def.code} filterBy="menu" title={title}
      description={menus.length > 1
        ? `${title}의 메뉴 ${menus.length}개(${menus.map((d) => d.label).join(", ")})에 대한 오류, 개선 요청, 문의를 한곳에서 받습니다. 올릴 때 메뉴를 고르면 그 메뉴 담당자가 답변합니다.`
        : "이 화면의 오류, 개선 요청, 문의를 남겨 주세요. 담당자가 확인하고 답변합니다."} />
  );
}

/** 전체 VOC: 권한 있는 모든 프로젝트 (관리자는 전부) */
export function AllVoc() {
  const me = useMe();
  const list = useProjects();
  if (!me.data || !list.data) return <PageContainer><PageSkeleton /></PageContainer>;
  const defs = accessibleDefs(list.data);
  return (
    <VocBoard me={me.data} defs={defs} filterBy="group" title="전체 VOC"
      description={me.data.is_admin
        ? "모든 프로젝트의 VOC입니다. 항목을 펼쳐 바로 답변하고 상태를 바꿀 수 있습니다."
        : "권한이 있는 모든 프로젝트의 VOC입니다. 담당자인 메뉴의 VOC는 펼쳐서 바로 답변할 수 있습니다."} />
  );
}

const STATUSES: (VocStatus | null)[] = [null, "open", "in_progress", "done", "rejected"];
const chip = (on: boolean) =>
  clsx("rounded-md px-3 py-1.5", on ? "bg-primary-subtle font-medium text-foreground" : "text-muted-foreground hover:text-foreground");

/** 목록에 보이는 위치 이름. 전체 VOC에서는 '묶음 · 메뉴'. */
function whereLabel(code: string, withGroup: boolean) {
  const d = findByCode(code);
  if (!d) return code;
  return withGroup && d.group ? `${d.group} · ${d.label}` : d.label;
}

function VocBoard({ me, defs, defaultCode, filterBy, title, description }: {
  me: Me; defs: ProjectDef[]; defaultCode?: string; filterBy: "menu" | "group"; title: string; description: string;
}) {
  const list = useVocs(filterBy === "menu" ? defs.map((d) => d.code) : undefined);
  const { get, set } = useUrlState();
  const status = get("status") as VocStatus | null;
  const where = get(filterBy); // menu: 프로젝트 code, group: 묶음 이름
  const openId = Number(get("voc") ?? 0);
  const [writing, setWriting] = useState(false);

  // 메뉴 필터 = 이 묶음의 메뉴, 묶음 필터 = 권한 있는 묶음
  const options: { key: string; label: string; codes: string[] }[] = filterBy === "menu"
    ? defs.map((d) => ({ key: d.code, label: d.label, codes: [d.code] }))
    : navGroups(defs).map((g) => ({ key: g.label, label: g.label, codes: g.items.map((d) => d.code) }));
  const picked = options.find((o) => o.key === where);
  const all = list.data ?? [];
  const inWhere = picked ? all.filter((v) => picked.codes.includes(v.project)) : all;
  const rows = status ? inWhere.filter((v) => v.status === status) : inWhere;
  const canManage = (v: Voc) => me.is_admin || me.roles[v.project] === "manager";
  const writable = defs.filter((d) => me.is_admin || me.roles[d.code]);
  const writeDefault = (filterBy === "menu" && picked?.key) || defaultCode;

  return (
    <PageContainer gap="lg">
      <PageHeader overline="VOC" title={title} description={description}
        aside={!writing && writable.length > 0 && (
          <button className="btn btn-primary" onClick={() => setWriting(true)}>
            <MessageSquarePlus size={15} strokeWidth={1.5} /> VOC 올리기
          </button>
        )} />

      {writing && (
        <VocForm defs={writable} grouped={filterBy === "group"} initial={writeDefault} onDone={() => setWriting(false)} />
      )}

      <div className="flex flex-col gap-2">
        {options.length > 1 && (
          <div className="flex flex-wrap items-center gap-1 text-sm" role="group" aria-label={filterBy === "menu" ? "메뉴" : "메뉴 묶음"}>
            {[null, ...options].map((o) => (
              <button key={o?.key ?? "all"} aria-pressed={(where ?? null) === (o?.key ?? null)} className={chip((where ?? null) === (o?.key ?? null))}
                onClick={() => set({ [filterBy]: o?.key ?? null, voc: null }, true)}>
                {o?.label ?? "전체"}{" "}
                <span className="tnum ml-0.5 text-xs text-muted-foreground">
                  {o ? all.filter((v) => o.codes.includes(v.project)).length : all.length}
                </span>
              </button>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1 text-sm" role="group" aria-label="상태">
          {STATUSES.map((s) => (
            <button key={s ?? "all"} aria-pressed={status === s} className={chip(status === s)}
              onClick={() => set({ status: s, voc: null }, true)}>
              {s ? VOC_STATUS[s] : "전체 상태"}{" "}
              <span className="tnum ml-0.5 text-xs text-muted-foreground">{s ? inWhere.filter((v) => v.status === s).length : inWhere.length}</span>
            </button>
          ))}
        </div>
      </div>

      {list.isError && <ErrorState error={list.error} onRetry={() => void list.refetch()} />}
      {list.isPending && <Skeleton className="h-48" />}
      {list.data && !rows.length && (
        <div className="surface">
          <EmptyState title={status || picked ? "조건에 맞는 VOC가 없습니다." : "아직 올라온 VOC가 없습니다."} />
        </div>
      )}
      {!!rows.length && (
        <ul className="surface divide-y divide-border">
          {rows.map((v) => (
            <VocItem key={v.id} voc={v} where={options.length > 1 || filterBy === "group" ? whereLabel(v.project, filterBy === "group") : null}
              canManage={canManage(v)} open={openId === v.id}
              onToggle={() => set({ voc: openId === v.id ? null : String(v.id) }, true)} />
          ))}
        </ul>
      )}
    </PageContainer>
  );
}

function VocForm({ defs, grouped, initial, onDone }: {
  defs: ProjectDef[]; grouped: boolean; initial?: string; onDone: () => void;
}) {
  const { create } = useVocActions();
  const [project, setProject] = useState(defs.some((d) => d.code === initial) ? initial! : defs[0].code);
  const [category, setCategory] = useState<VocCategory>("improve");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const ready = title.trim() && body.trim();
  return (
    <form className="surface flex flex-col gap-4 p-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) create.mutate({ project, body: { category, title: title.trim(), body: body.trim() } }, { onSuccess: onDone });
      }}>
      <div className="flex flex-wrap gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="field-label">메뉴</span>
          {defs.length > 1 ? (
            <select className="field min-w-44" value={project} onChange={(e) => setProject(e.target.value)}>
              {grouped
                ? navGroups(defs).map((g) => g.items.length > 1 ? (
                  <optgroup key={g.key} label={g.label}>
                    {g.items.map((d) => <option key={d.code} value={d.code}>{d.label}</option>)}
                  </optgroup>
                ) : <option key={g.key} value={g.items[0].code}>{g.items[0].label}</option>)
                : defs.map((d) => <option key={d.code} value={d.code}>{d.label}</option>)}
            </select>
          ) : (
            <span className="field flex min-w-44 items-center text-muted-foreground">{defs[0].label}</span>
          )}
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="field-label">구분</span>
          <select className="field min-w-32" value={category} onChange={(e) => setCategory(e.target.value as VocCategory)}>
            {(Object.keys(VOC_CATEGORY) as VocCategory[]).map((c) => <option key={c} value={c}>{VOC_CATEGORY[c]}</option>)}
          </select>
        </label>
        <label className="flex min-w-64 flex-1 flex-col gap-1.5">
          <span className="field-label">제목</span>
          <input className="field" value={title} maxLength={200} placeholder="한 줄로 요약해 주세요"
            onChange={(e) => setTitle(e.target.value)} autoFocus />
        </label>
      </div>
      <label className="flex flex-col gap-1.5">
        <span className="field-label">내용</span>
        <textarea className="field min-h-32 py-2 leading-6" value={body} maxLength={10_000}
          placeholder="어느 화면에서 무엇을 했을 때 어떻게 되었는지, 무엇을 원하는지 적어 주세요. (예: PUB No, 범례 기준)"
          onChange={(e) => setBody(e.target.value)} />
      </label>
      {create.isError && <ErrorState error={create.error} />}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn" onClick={onDone}>취소</button>
        <button type="submit" className="btn btn-primary" disabled={!ready || create.isPending}>
          {create.isPending ? "올리는 중…" : "올리기"}
        </button>
      </div>
    </form>
  );
}

function VocItem({ voc: v, where, canManage, open, onToggle }: {
  voc: Voc; where: string | null; canManage: boolean; open: boolean; onToggle: () => void;
}) {
  return (
    <li>
      <button className={clsx("grid w-full items-center gap-4 px-6 py-4 text-left hover:bg-muted/60",
        where ? "grid-cols-[5.5rem_9rem_4.5rem_1fr_auto_auto]" : "grid-cols-[5.5rem_4.5rem_1fr_auto_auto]")}
        aria-expanded={open} onClick={onToggle}>
        <VocStatusBadge status={v.status} />
        {where && <span className="truncate text-sm" title={where}>{where}</span>}
        <span className="text-sm text-muted-foreground">{VOC_CATEGORY[v.category]}</span>
        <span className="min-w-0 truncate">
          {v.title}
          {v.reply && <span className="ml-2 text-xs text-muted-foreground">답변 있음</span>}
        </span>
        <span className="text-sm whitespace-nowrap text-muted-foreground">
          {v.author_name} · <span className="tnum">{formatDateTime(v.created_at).slice(0, 10)}</span>
        </span>
        <ChevronDown size={14} className={clsx("text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div className="flex flex-col gap-5 px-6 pb-6 md:pl-32">
          <p className="max-w-[72ch] text-sm leading-7 whitespace-pre-wrap">{v.body}</p>
          {v.reply && !canManage && (
            <div className="border-l-2 border-primary pl-4">
              <p className="text-xs text-muted-foreground">{v.replied_by_name} 답변 · {formatDateTime(v.replied_at)}</p>
              <p className="mt-1 max-w-[72ch] text-sm leading-7 whitespace-pre-wrap">{v.reply}</p>
            </div>
          )}
          {canManage && <VocReply key={`${v.id}:${v.status}:${v.reply ?? ""}`} voc={v} />}
        </div>
      )}
    </li>
  );
}

/** 담당자·관리자: 상태와 답변을 한 번에 저장 */
function VocReply({ voc: v }: { voc: Voc }) {
  const { update } = useVocActions();
  const [status, setStatus] = useState<VocStatus>(v.status === "open" ? "in_progress" : v.status);
  const [reply, setReply] = useState(v.reply ?? "");
  const changed = status !== v.status || reply.trim() !== (v.reply ?? "");
  return (
    <div className="flex flex-col gap-3 border-l-2 border-primary pl-4">
      <div className="flex items-center justify-between gap-3">
        <span className="field-label">담당자 답변</span>
        {v.replied_at && <span className="text-xs text-muted-foreground">{v.replied_by_name} · {formatDateTime(v.replied_at)}</span>}
      </div>
      <textarea className="field min-h-24 py-2 leading-6" value={reply} placeholder="답변 (올린 사람과 이 메뉴의 멤버가 봅니다)"
        onChange={(e) => setReply(e.target.value)} />
      {update.isError && <ErrorState error={update.error} />}
      <div className="flex items-center justify-end gap-2">
        <label className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">상태</span>
          <select className="field h-9" value={status} onChange={(e) => setStatus(e.target.value as VocStatus)}>
            {(Object.keys(VOC_STATUS) as VocStatus[]).map((s) => <option key={s} value={s}>{VOC_STATUS[s]}</option>)}
          </select>
        </label>
        <button className="btn btn-primary" disabled={!changed || update.isPending}
          onClick={() => update.mutate({ project: v.project, id: v.id, body: { status, reply: reply.trim() || null } })}>
          {update.isPending ? "저장 중…" : "저장"}
        </button>
      </div>
    </div>
  );
}
