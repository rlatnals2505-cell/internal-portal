import type { ComponentType, LazyExoticComponent } from "react";

export interface ProjectTabDef {
  path: string;
  label: string;
  page: LazyExoticComponent<ComponentType>;
  /** 판정 단계(meta.stages의 code)를 판정하는 탭이면 그 코드. 판정 이력에서 그 단계 판정을 누르면 이 탭에서 연다 */
  stage?: string;
}

export interface ProjectDef {
  code: string; // 백엔드 config.py의 code와 같아야 한다 (CI 검사)
  route: string; // URL용 (예: change-point)
  label: string;
  category: string;
  /** 메뉴 묶음 (예: "지수 관리"). 같은 group의 프로젝트는 상단바에 탭 하나로 묶이고, 사이드바에 하위 메뉴로 나온다. */
  group?: string;
  /** dashboard: 판정 없는 조회 화면 (판정 이력 탭이 없고, 조회 권한만 요청할 수 있다). 기본 judgment */
  kind?: "judgment" | "dashboard";
  tabs: ProjectTabDef[]; // 판정 이력(판정형만)·VOC·설정 탭은 자동 추가. VOC는 메뉴 묶음에 하나
}
