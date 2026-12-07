/** 관리자 화면 메뉴 (/admin/<path>). 사이드바와 AdminPage가 같이 쓴다. */
export const ADMIN_TABS = [
  { path: "", label: "운영 현황" },
  { path: "users", label: "사용자" },
  { path: "projects", label: "프로젝트" },
  { path: "notices", label: "공지사항" },
  { path: "audit", label: "감사 로그" },
] as const;
