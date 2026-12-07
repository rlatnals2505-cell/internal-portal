// 프로젝트 등록. 상단바·사이드바·라우트가 이 목록에서 자동으로 만들어진다.
// lazy로 불러오므로 프로젝트가 늘어도 첫 화면은 느려지지 않는다.
// 이 파일은 core(관리자 승인)다. 새 프로젝트 등록은 MR로 요청한다.
import { lazy } from "react";
import type { ProjectDef, ProjectTabDef } from "@/projects/types";

/** 메뉴 묶음 안의 대시보드형 프로젝트 하나 (판정 없이 '대시보드' 탭 하나) */
const dashboardMenu = (code: string, label: string, group: string, page: ProjectTabDef["page"]): ProjectDef => ({
  code, route: code.replace(/_/g, "-"), label, category: group, group, kind: "dashboard",
  tabs: [{ path: "dashboard", label: "대시보드", page }],
});

export const projects: ProjectDef[] = [
  {
    code: "change_point",
    route: "change-point",
    label: "변경점 관리",
    category: "공정",
    tabs: [
      { path: "judge", label: "Inline 판정", page: lazy(() => import("@/projects/change-point/Judge")) },
      { path: "yield", label: "수율 판정", stage: "yield", page: lazy(() => import("@/projects/change-point/JudgeYield")) },
      { path: "auto-review", label: "자동판정 정합성", page: lazy(() => import("@/projects/change-point/AutoJudgeReview")) },
    ],
  },
  // ---- 자동화 관리 (대시보드형: 판정 없음)
  dashboardMenu("auto_alpha", "AutoA 자동화", "자동화 관리", lazy(() => import("@/projects/auto-alpha/Dashboard"))),
  dashboardMenu("auto_beta", "AutoB", "자동화 관리", lazy(() => import("@/projects/auto-beta/Dashboard"))),
  dashboardMenu("auto_gamma", "AutoC", "자동화 관리", lazy(() => import("@/projects/auto-gamma/Dashboard"))),
  // ---- 지수 관리 (대시보드형: 판정 없음)
  dashboardMenu("idx_a", "지수A", "지수 관리", lazy(() => import("@/projects/idx-a/Dashboard"))),
  dashboardMenu("idx_b", "지수B", "지수 관리", lazy(() => import("@/projects/idx-b/Dashboard"))),
  dashboardMenu("idx_c", "지수C", "지수 관리", lazy(() => import("@/projects/idx-c/Dashboard"))),
  dashboardMenu("idx_d", "지수D", "지수 관리", lazy(() => import("@/projects/idx-d/Dashboard"))),
  dashboardMenu("idx_e", "지수E", "지수 관리", lazy(() => import("@/projects/idx-e/Dashboard"))),
  dashboardMenu("idx_f", "지수F", "지수 관리", lazy(() => import("@/projects/idx-f/Dashboard"))),
];

/** 같은 group끼리 묶은 목록 (registry 순서 유지). group이 없으면 프로젝트 하나가 한 묶음. */
export function navGroups(list: ProjectDef[] = projects): { key: string; label: string; items: ProjectDef[] }[] {
  const out: { key: string; label: string; items: ProjectDef[] }[] = [];
  for (const p of list) {
    const key = p.group ?? `project:${p.code}`;
    const g = out.find((x) => x.key === key);
    if (g) g.items.push(p);
    else out.push({ key, label: p.group ?? p.label, items: [p] });
  }
  return out;
}

/** 권한 있는 프로젝트(registry 순서). 관리자는 모든 프로젝트에서 담당자 권한이라 서버가 role을 채워 준다. */
export function accessibleDefs(list: { code: string; role: string | null }[] | undefined): ProjectDef[] {
  const allowed = new Set((list ?? []).filter((p) => p.role).map((p) => p.code));
  return projects.filter((d) => allowed.has(d.code));
}

export const findProject = (route: string) => projects.find((p) => p.route === route);
export const findByCode = (code: string) => projects.find((p) => p.code === code);
