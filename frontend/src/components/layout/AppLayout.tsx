import { NavLink, Outlet, useLocation, useParams } from "react-router-dom";
import { useState } from "react";
import { ChevronDown, MessageSquare, Monitor, Moon, PanelLeftClose, PanelLeftOpen, Rows3, Rows4, ShieldCheck, Sun } from "lucide-react";
import clsx from "clsx";
import { useMe, useProjects } from "@/lib/queries";
import { accessibleDefs, findProject, navGroups } from "@/projects/registry";
import type { ProjectDef } from "@/projects/types";
import { useTheme, type ThemeMode } from "@/lib/theme";
import { ADMIN_TABS } from "@/pages/admin/tabs";

const THEMES: [ThemeMode, string, typeof Sun][] = [["light", "라이트", Sun], ["dark", "다크", Moon], ["system", "시스템 설정 따름", Monitor]];
const MAX_TOP = 6; // 상단에 직접 보이는 메뉴 묶음 수. 나머지는 '더보기'

// 상단 프로젝트 탭: 선택된 탭은 글자색 + 아래 2px 선으로만 표시 (면을 칠하지 않는다)
const topTab = (active: boolean) =>
  clsx("relative flex h-full items-center px-3 text-sm",
    active
      ? "font-medium text-foreground after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:bg-primary"
      : "text-muted-foreground hover:text-foreground");

function TopBar() {
  const me = useMe();
  const list = useProjects();
  const { project } = useParams();
  const { mode, setMode, density, setDensity } = useTheme();
  const [more, setMore] = useState(false);
  const path = useLocation().pathname;
  const inAdmin = path.startsWith("/admin");
  const inVoc = path === "/voc";
  const env = import.meta.env.VITE_ENV ?? "local";

  // 권한 있는 프로젝트만, 같은 group은 탭 하나로 묶어 표시 (누르면 묶음의 첫 메뉴로).
  // TODO: 즐겨찾기(/api/preferences/global/favorites) 우선 정렬
  const groups = navGroups(accessibleDefs(list.data));
  const current = project ? findProject(project) : undefined;
  const isActive = (items: ProjectDef[]) => !!current && items.some((d) => d.code === current.code);
  const top = groups.slice(0, MAX_TOP);
  const rest = groups.slice(MAX_TOP);

  return (
    <header className="flex h-14 shrink-0 items-center gap-6 border-b border-border bg-surface px-6">
      <NavLink to="/" className="flex items-baseline gap-2">
        <span className="text-base font-semibold tracking-[-0.01em]">판정 포털</span>
        <span className="text-xs font-semibold tracking-[0.12em] text-muted-foreground">JUDGMENT</span>
      </NavLink>
      <span className="h-5 w-px bg-border" aria-hidden />
      <nav className="flex h-full items-center">
        {top.map((g) => (
          <NavLink key={g.key} to={`/p/${g.items[0].route}`} className={topTab(isActive(g.items))}
            title={g.items.length > 1 ? g.items.map((d) => d.label).join(" · ") : undefined}>
            {g.label}
          </NavLink>
        ))}
        {rest.length > 0 && (
          <div className="relative h-full">
            <button className={clsx(topTab(false), "gap-1")} onClick={() => setMore(!more)}>
              더보기 <ChevronDown size={14} />
            </button>
            {more && (
              <div className="absolute z-30 mt-1 min-w-44 rounded-lg border border-border bg-surface-raised p-1 shadow-popover" onMouseLeave={() => setMore(false)}>
                {rest.map((g) => (
                  <NavLink key={g.key} to={`/p/${g.items[0].route}`}
                    className="block rounded-md px-3 py-2 text-sm hover:bg-muted">
                    {g.label}
                  </NavLink>
                ))}
              </div>
            )}
          </div>
        )}
      </nav>
      <div className="ml-auto flex items-center gap-2 text-sm">
        {/* 전체 VOC: 권한 있는 모든 프로젝트 (관리자는 전부) */}
        <NavLink to="/voc" className={clsx("btn-ghost h-8 w-auto gap-1.5 px-2.5 text-sm", inVoc ? "font-medium text-foreground" : "text-muted-foreground")}>
          <MessageSquare size={16} strokeWidth={1.5} /> 전체 VOC
        </NavLink>
        {me.data?.is_admin && (
          // 포털 관리자에게만 보이는 메뉴 (권한 확인은 백엔드 /api/admin이 다시 한다)
          <NavLink to="/admin" className={clsx("btn-ghost h-8 w-auto gap-1.5 px-2.5 text-sm", inAdmin ? "font-medium text-foreground" : "text-muted-foreground")}>
            <ShieldCheck size={16} strokeWidth={1.5} /> 관리
          </NavLink>
        )}
        {env !== "prod" && (
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold tracking-[0.08em] text-muted-foreground">
            {env.toUpperCase()}
          </span>
        )}
        <button className="btn-ghost" aria-label={density === "compact" ? "표 밀도: 촘촘 (보통으로 바꾸기)" : "표 밀도: 보통 (촘촘으로 바꾸기)"}
          title={density === "compact" ? "표 밀도: 촘촘" : "표 밀도: 보통"}
          onClick={() => setDensity(density === "compact" ? "comfortable" : "compact")}>
          {density === "compact" ? <Rows4 size={16} strokeWidth={1.5} /> : <Rows3 size={16} strokeWidth={1.5} />}
        </button>
        <div className="flex items-center rounded-md bg-muted p-0.5" role="radiogroup" aria-label="테마">
          {THEMES.map(([m, label, Icon]) => (
            <button key={m} role="radio" aria-checked={mode === m} aria-label={label} title={label} onClick={() => setMode(m)}
              className={clsx("inline-flex size-7 items-center justify-center rounded-sm",
                mode === m ? "bg-surface text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
              <Icon size={14} strokeWidth={1.5} />
            </button>
          ))}
        </div>
        {me.data && (
          <span className="flex items-center gap-2 pl-2">
            <span className="flex size-7 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground" aria-hidden>
              {me.data.name.slice(0, 1)}
            </span>
            <span>{me.data.name}</span>
            <span className="tnum text-xs text-muted-foreground">{me.data.emp_no}</span>
          </span>
        )}
      </div>
    </header>
  );
}

const sideLink = (active: boolean, sub = false) =>
  clsx("relative block rounded-md py-2 text-sm", sub ? "pr-3 pl-6" : "px-3",
    active
      ? "bg-primary-subtle font-medium text-foreground before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full before:bg-primary"
      : "text-muted-foreground hover:bg-muted hover:text-foreground");

/** 메뉴의 탭. 메뉴 묶음이면 VOC는 묶음에 하나라 메뉴 탭에서 빠지고 사이드바 아래에 따로 나온다. */
function projectTabs(def: ProjectDef, role: string | undefined) {
  return [
    ...def.tabs.map((t) => ({ to: `/p/${def.route}/${t.path}`, label: t.label })),
    ...(def.kind === "dashboard" ? [] : [{ to: `/p/${def.route}/history`, label: "판정 이력" }]),
    ...(def.group ? [] : [{ to: `/p/${def.route}/voc`, label: "VOC" }]),
    ...(role === "manager" ? [{ to: `/p/${def.route}/settings`, label: "설정" }] : []),
  ];
}

function SideBar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const { project } = useParams();
  const def = project ? findProject(project) : undefined;
  const me = useMe();
  const list = useProjects();
  const accessible = accessibleDefs(list.data);
  const path = useLocation().pathname;
  const inAdmin = path.startsWith("/admin");
  const onVoc = !!def && path === `/p/${def.route}/voc`;
  let head: { category: string; label: string };
  let tabs: { to: string; label: string; end?: boolean }[];
  let menus: ProjectDef[] | null = null; // 메뉴 묶음이면 하위 메뉴 목록
  if (inAdmin && me.data?.is_admin) {
    head = { category: "관리자", label: "포털 관리" };
    tabs = ADMIN_TABS.map((t) => ({ to: `/admin${t.path ? `/${t.path}` : ""}`, label: t.label, end: true }));
  } else if (def) {
    const role = me.data?.is_admin ? "manager" : me.data?.roles[def.code];
    tabs = projectTabs(def, role);
    if (def.group) {
      head = { category: "메뉴", label: def.group };
      menus = accessible.filter((d) => d.group === def.group);
      if (!menus.some((d) => d.code === def.code)) menus = [def, ...menus]; // 권한 없는 메뉴를 직접 연 경우
    } else {
      head = { category: def.category, label: def.label };
    }
  } else {
    return null;
  }
  return (
    <nav className={clsx("flex shrink-0 flex-col border-r border-border bg-background py-4 transition-[width] duration-200",
      collapsed ? "w-14 items-center" : "w-56 px-3")}>
      <div className={clsx("mb-4 flex items-start", collapsed ? "justify-center" : "justify-between pl-3")}>
        {!collapsed && (
          <div className="min-w-0">
            <p className="overline">{head.category}</p>
            <p className="mt-1 truncate text-base font-semibold">{head.label}</p>
          </div>
        )}
        <button className="btn-ghost size-8" onClick={onToggle} aria-label={collapsed ? "사이드바 펼치기" : "사이드바 접기"}>
          {collapsed ? <PanelLeftOpen size={16} strokeWidth={1.5} /> : <PanelLeftClose size={16} strokeWidth={1.5} />}
        </button>
      </div>
      {!collapsed && !menus && tabs.map((t) => (
        <NavLink key={t.to} to={t.to} end={t.end} className={({ isActive }) => sideLink(isActive)}>
          {t.label}
        </NavLink>
      ))}
      {!collapsed && menus && (
        // 메뉴 묶음: 하위 메뉴 목록, 지금 메뉴 아래에 그 메뉴의 탭(대시보드 또는 판정 대상·판정 이력, 설정),
        // 맨 아래에 묶음 공통 VOC 하나 (올릴 때 메뉴를 고른다)
        <ul className="flex flex-col gap-0.5">
          {menus.map((m) => {
            const open = m.code === def?.code && !onVoc;
            return (
              <li key={m.code}>
                <NavLink to={`/p/${m.route}`} aria-current={open ? "true" : undefined}
                  className={clsx("block rounded-md px-3 py-2 text-sm",
                    open ? "font-medium text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
                  {m.label}
                </NavLink>
                {open && (
                  <div className="mt-0.5 mb-2 flex flex-col gap-0.5">
                    {tabs.map((t) => (
                      <NavLink key={t.to} to={t.to} end={t.end} className={({ isActive }) => sideLink(isActive, true)}>
                        {t.label}
                      </NavLink>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
          <li className="mt-2 border-t border-border pt-2">
            <NavLink to={`/p/${def!.route}/voc`} className={() => sideLink(onVoc)}>VOC</NavLink>
          </li>
        </ul>
      )}
    </nav>
  );
}

export default function AppLayout() {
  const [collapsed, setCollapsed] = useState(false);
  return (
    <div className="flex h-screen flex-col bg-background text-foreground">
      <TopBar />
      <div className="flex min-h-0 flex-1">
        <SideBar collapsed={collapsed} onToggle={() => setCollapsed(!collapsed)} />
        <main className="min-w-0 flex-1 overflow-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
