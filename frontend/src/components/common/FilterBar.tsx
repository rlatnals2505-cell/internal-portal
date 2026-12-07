// 조회 필터(server=true: [조회] 시 서버 재조회)와 좁히기 필터(브라우저에서 즉시)를 나눠 보여준다.
// 모든 값은 URL에 둔다. 개인 저장 필터는 /api/preferences/{project}/saved_filters.
import { useMemo, useState } from "react";
import { RotateCcw, Search } from "lucide-react";
import type { ItemRow, ProjectMeta } from "@/lib/types";
import { defaultPeriod, useUrlState } from "@/lib/urlState";

export function useServerFilters(meta: ProjectMeta | undefined) {
  const { get } = useUrlState();
  return useMemo(() => {
    const out: Record<string, string> = {};
    for (const f of meta?.filters ?? []) {
      if (!f.server) continue;
      if (f.kind === "date_range") {
        const days = (f.default as { days?: number } | null)?.days ?? 60;
        const d = defaultPeriod(days);
        out.from = get("from") ?? d.from;
        out.to = get("to") ?? d.to;
      } else if (get(f.name)) out[f.name] = get(f.name)!;
    }
    return out;
  }, [meta, get]);
}

/** 좁히기 필터 + 판정 상태 필터를 적용한다. 상태 기본값은 미판정. */
export function useClientFilter(meta: ProjectMeta | undefined, rows: ItemRow[]) {
  const { get } = useUrlState();
  return useMemo(() => {
    const status = get("status") ?? "unjudged";
    const q = (get("q") ?? "").toLowerCase();
    return rows.filter((r) => {
      if (status === "unjudged" && r.judgment) return false;
      if (status !== "all" && status !== "unjudged" && r.judgment?.result_code !== status) return false;
      for (const f of meta?.filters ?? []) {
        if (f.server || f.kind !== "multi_select") continue;
        const sel = get(f.name)?.split(",").filter(Boolean);
        if (sel?.length && !sel.includes(String(r[f.name] ?? ""))) return false;
      }
      if (q && !Object.values(r).some((v) => typeof v !== "object" && String(v ?? "").toLowerCase().includes(q))) return false;
      return true;
    });
  }, [meta, rows, get]);
}

export default function FilterBar({ meta, rows, onQuery }: { meta: ProjectMeta; rows: ItemRow[]; onQuery: () => void }) {
  const { get, set } = useUrlState();
  const server = useServerFilters(meta);
  const [draft, setDraft] = useState(server);
  // URL이 바뀌면(필터 초기화, 뒤로 가기, 링크 이동) 입력 중이던 값을 URL 값으로 되돌린다.
  // 검색어·상태처럼 다른 파라미터만 바뀐 경우는 건드리지 않도록 값으로 비교한다.
  const serverKey = JSON.stringify(server);
  const [synced, setSynced] = useState(serverKey);
  if (synced !== serverKey) {
    setSynced(serverKey);
    setDraft(server);
  }

  const options = (name: string) =>
    [...new Set(rows.map((r) => String(r[name] ?? "")).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ko", { numeric: true })); // R2가 R10보다 앞

  return (
    <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
      {/* 서버 조회 조건 (기간) + [조회] */}
      {meta.filters.filter((f) => f.server && f.kind === "date_range").map((f) => (
        <div key={f.name} className="flex items-end gap-2">
          <label className="flex flex-col gap-1.5">
            <span className="field-label">{f.label}</span>
            <span className="flex items-center gap-2">
              <input type="date" aria-label={`${f.label} 시작`} className="field tnum" value={draft.from ?? ""}
                onChange={(e) => setDraft({ ...draft, from: e.target.value })} />
              <span className="text-muted-foreground">–</span>
              <input type="date" aria-label={`${f.label} 끝`} className="field tnum" value={draft.to ?? ""}
                onChange={(e) => setDraft({ ...draft, to: e.target.value })} />
            </span>
          </label>
          <button className="btn btn-primary" onClick={() => { set(draft); onQuery(); }}>조회</button>
        </div>
      ))}

      <span className="hidden h-9 w-px self-end bg-border sm:block" aria-hidden />

      {/* 좁히기 (브라우저에서 바로) */}
      <label className="flex flex-col gap-1.5">
        <span className="field-label">상태</span>
        <select className="field min-w-28" value={get("status") ?? "unjudged"}
          onChange={(e) => set({ status: e.target.value }, true)}>
          <option value="unjudged">미판정</option>
          <option value="all">전체</option>
          {meta.result_codes.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
        </select>
      </label>

      {meta.filters.filter((f) => !f.server && f.kind === "multi_select").map((f) => (
        <label key={f.name} className="flex flex-col gap-1.5">
          <span className="field-label">{f.label}</span>
          {/* TODO: shadcn 멀티 선택 컴포넌트로 교체 */}
          <select className="field min-w-28" value={get(f.name) ?? ""}
            onChange={(e) => set({ [f.name]: e.target.value }, true)}>
            <option value="">전체</option>
            {options(f.name).map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        </label>
      ))}

      <label className="flex flex-col gap-1.5">
        <span className="field-label">검색</span>
        <span className="relative">
          <Search size={14} strokeWidth={1.5} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground" />
          <input className="field w-56 pl-8" value={get("q") ?? ""}
            onChange={(e) => set({ q: e.target.value }, true)} placeholder="목록에서 찾기" />
        </span>
      </label>

      <button className="btn ml-auto border-transparent bg-transparent text-muted-foreground hover:text-foreground"
        onClick={() => set(Object.fromEntries([...meta.filters.map((f) => [f.name, null]), ["from", null], ["to", null], ["status", null], ["q", null]]))}>
        <RotateCcw size={14} strokeWidth={1.5} /> 필터 초기화
      </button>
      {/* TODO: [현재 조건 저장] / [내 필터 ▾] — savePreference(project, "saved_filters", [...]) */}
    </div>
  );
}
