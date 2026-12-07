import { Link } from "react-router-dom";
import { useState } from "react";
import { useMe, useProjects } from "@/lib/queries";
import { navGroups, projects as registry } from "@/projects/registry";
import { api, ApiError } from "@/lib/api";
import { ArrowUpRight } from "lucide-react";
import type { ProjectDef } from "@/projects/types";
import DataAsOf from "@/components/common/DataAsOf";
import PageHeader from "@/components/common/PageHeader";
import NoticeList from "@/components/common/NoticeList";
import PageContainer from "@/components/layout/PageContainer";

export default function Home() {
  const me = useMe();
  const projects = useProjects();
  const [requested, setRequested] = useState<Record<string, boolean>>({});
  const [failed, setFailed] = useState<Record<string, string>>({});
  const mine = (projects.data ?? []).filter((p) => p.role);
  const others = (projects.data ?? []).filter((p) => !p.role);

  const requestAccess = async (code: string, role: "viewer" | "judge") => {
    setFailed((f) => {
      const next = { ...f };
      delete next[code];
      return next;
    });
    try {
      await api(`/api/projects/${code}/access-requests`, { json: { requested_role: role } });
      setRequested((r) => ({ ...r, [code]: true }));
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : "요청에 실패했습니다.";
      setFailed((f) => ({ ...f, [code]: msg }));
    }
  };

  const totalUnjudged = mine.reduce((n, p) => n + (p.unjudged ?? 0), 0);
  const isDashboard = (code: string) => registry.find((d) => d.code === code)?.kind === "dashboard";
  // 메뉴 묶음(group)별 섹션. 묶음 없는 프로젝트는 '프로젝트' 섹션 하나에 모은다.
  const byCode = new Map(mine.map((p) => [p.code, p]));
  const defs = registry.filter((d) => byCode.has(d.code));
  const sections = navGroups(defs.map((d) => (d.group ? d : { ...d, group: "프로젝트" }))).map((g) => {
    const items = g.items.map((d) => ({ def: registry.find((x) => x.code === d.code)!, p: byCode.get(d.code)! }));
    return { key: g.key, label: g.label, items, unjudged: items.reduce((n, x) => n + (x.p.unjudged ?? 0), 0) };
  });

  return (
    <PageContainer gap="lg">
      <PageHeader
        overline="판정 포털"
        title={<>안녕하세요{me.data ? <>, <span className="font-normal">{me.data.name}</span>님</> : ""}</>}
        description={mine.length
          ? <>판정을 기다리는 항목이 <b className="tnum font-semibold text-foreground">{totalUnjudged}</b>건 있습니다.</>
          : "접근 가능한 프로젝트가 없습니다. 아래에서 권한을 요청하세요."}
      />

      <NoticeList />

      {sections.map((sec) => (
        <section key={sec.key}>
          <h2 className="mb-4 flex items-baseline gap-2 text-xs font-semibold tracking-[0.04em] text-muted-foreground">
            {sec.label}
            {sec.unjudged > 0 && <span className="tnum font-normal">미판정 {sec.unjudged}</span>}
          </h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4">
            {sec.items.map(({ def, p }) => (
              <Link key={p.code} to={cardLink(def)}
                className="surface group flex flex-col gap-6 p-6 hover:border-muted-foreground/40">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    {!def.group && <p className="overline mb-1.5">{def.category}</p>}
                    <p className="text-lg font-medium tracking-[-0.01em]">{def.label}</p>
                  </div>
                  <ArrowUpRight size={18} strokeWidth={1.5}
                    className="text-muted-foreground group-hover:text-primary" aria-hidden />
                </div>
                <div className="flex items-end justify-between">
                  {def.kind === "dashboard" ? (
                    <p className="text-xs text-muted-foreground">대시보드</p>
                  ) : (
                    <div>
                      <p className="text-xs text-muted-foreground">미판정</p>
                      <p className="tnum mt-0.5 text-2xl tracking-[-0.02em]">{p.unjudged ?? "-"}</p>
                    </div>
                  )}
                  <DataAsOf value={p.data_as_of} realtime={p.refresh_mode === "realtime"} />
                </div>
              </Link>
            ))}
          </div>
        </section>
      ))}

      {others.length > 0 && (
        <section>
          <h2 className="mb-4 text-xs font-semibold tracking-[0.04em] text-muted-foreground">다른 프로젝트</h2>
          <ul className="surface divide-y divide-border">
            {others.map((p) => (
              <li key={p.code} className="flex items-center gap-3 px-6 py-4 text-sm">
                <span className="flex-1 font-medium">{p.name}</span>
                {failed[p.code] && <span role="alert" className="text-danger">{failed[p.code]}</span>}
                {requested[p.code] ? <span className="text-muted-foreground">요청됨</span> : (
                  <>
                    <button className="btn btn-sm" onClick={() => void requestAccess(p.code, "viewer")}>조회 권한 요청</button>
                    {!isDashboard(p.code) && ( // 대시보드형은 판정이 없어 조회 권한만
                      <button className="btn btn-sm" onClick={() => void requestAccess(p.code, "judge")}>판정 권한 요청</button>
                    )}
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {/* TODO: 내 최근 판정 10건 */}
    </PageContainer>
  );
}

/** 판정형은 미판정 목록으로, 대시보드형은 대시보드로 */
const cardLink = (def: ProjectDef) => (def.kind === "dashboard" ? `/p/${def.route}` : `/p/${def.route}?status=unjudged`);
