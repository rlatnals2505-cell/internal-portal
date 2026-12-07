// API 타입. `npm run api:gen`(orval)으로 생성한 타입으로 교체할 수 있다. 백엔드 app/core/schemas.py와 일치.
export type Role = "viewer" | "judge" | "manager";
/** 판정형(리스트·팝업·판정) | 대시보드형(조회만, 판정 없음) */
export type ProjectKind = "judgment" | "dashboard";

export interface Me { emp_no: string; name: string; dept: string | null; is_admin: boolean; roles: Record<string, Role> }

export interface ProjectSummary {
  code: string; name: string; category: string | null; refresh_mode: "realtime" | "daily"; kind?: ProjectKind;
  role: Role | null; data_as_of: string | null; unjudged: number | null;
}

export interface FilterSpec { name: string; label: string; kind: "date_range" | "multi_select" | "select" | "text"; server: boolean; default: unknown }
export interface ResultCodeSpec { code: string; label: string; color: string | null; color_dark: string | null }
export interface ColumnSpec {
  name: string; label: string; kind: "text" | "number" | "date" | "status"; digits: number | null;
  exportable?: boolean; // false면 엑셀 내보내기에서 빠진다 (기본 true)
}

export interface ProjectMeta {
  code: string; name: string; refresh_mode: "realtime" | "daily"; kind?: ProjectKind; target_key_fields: string[];
  filters: FilterSpec[]; columns: ColumnSpec[]; color_by: string[]; color_by_labels?: Record<string, string>;
  default_color_by: string; result_codes: ResultCodeSpec[];
  /** 팝업 '자동판정 Fail만 보기' 기본값 (개인 설정이 없을 때) */
  auto_judge_focus?: boolean;
  /** 추가 판정 단계 (예: 변경점 수율 판정). 없으면 단계 구분 없음 */
  stages?: StageSpec[];
  /** stages가 있을 때 기본 단계 이름 */
  default_stage_label?: string;
}

/** 판정 단계 하나: 그 단계 리스트의 컬럼·필터·범례 기준 */
export interface StageSpec {
  code: string; label: string; columns: ColumnSpec[]; filters: FilterSpec[];
  /** 판정 키에 붙는 값 (예: { stage: "YIELD" } → PUB_NO=..|STAGE=YIELD) */
  key_extra: Record<string, string>;
  color_by: string[]; color_by_labels?: Record<string, string>; default_color_by: string;
}

export interface JudgmentState { result_code: string; comment: string | null; judged_by_name: string; judged_at: string; version: number }

export type ItemRow = Record<string, unknown> & { target_key: string; judgment: JudgmentState | null };
export interface ItemsResponse {
  data_as_of: string | null; rows: ItemRow[];
  summary: { total: number; unjudged: number; by_code: Record<string, number> };
}

export interface ChartSpec {
  id: string; title: string;
  /** 제목 아래 작은 글씨 (예: 계측 스텝 이름) */
  subtitle?: string | null;
  kind: "scatter" | "box" | "line" | "bar" | "stats" | "figure"; group: string | null;
  /** 같은 row 값의 그래프는 팝업에서 한 줄에 나란히 놓는다 (예: 스캐터 + 박스) */
  row?: string | null;
  x: string | null; y: string | null; x_label: string | null; y_label: string | null;
  data_ref: string | null; figure: Record<string, unknown> | null;
}

export type Columnar = Record<string, unknown[]>;

/** 대시보드 맨 위 숫자 하나. delta는 비교 기간 대비 변화량 */
export interface Kpi {
  label: string; value: number | null; unit: string; digits: number;
  delta: number | null; delta_label: string | null; hint: string | null;
}
export interface DashboardTable { id: string; title: string; columns: ColumnSpec[]; rows: Record<string, unknown>[] }
export interface Dashboard {
  data_as_of: string | null; kpis: Kpi[]; charts: ChartSpec[]; datasets: Record<string, Columnar>; tables: DashboardTable[];
}

/** 자동판정 결과. NA = 데이터 부족, PENDING = 수집 중 */
export type AutoResult = "PASS" | "FAIL" | "NA" | "PENDING";
export interface AutoCheck { name: string; label: string; result: AutoResult; value: string | null; threshold: string | null }
/** 팝업 한 줄(ChartSpec.row와 같은 키)의 자동판정 */
export interface AutoJudgmentRow { row: string; title: string; step: string | null; result: AutoResult; checks: AutoCheck[] }
/** 최종판정을 돕는 자동판정. 최종판정이 아니므로 result_codes 색을 쓰지 않는다 */
export interface AutoJudgment {
  result: AutoResult; label: string; note: string | null; fail_count: number; total: number; rows: AutoJudgmentRow[];
}

export interface ItemDetail {
  target_key: string; attrs: Record<string, unknown>; data_as_of: string | null;
  fields: Record<string, unknown>; datasets: Record<string, Columnar>; charts: ChartSpec[];
  /** 자동판정이 있는 프로젝트만 */
  auto_judgment?: AutoJudgment | null;
  judgment: JudgmentState | null; version: number;
}

export interface SaveJudgmentIn {
  key: string; result_code: string; comment?: string | null; expected_version: number;
  query_context?: Record<string, unknown> | null;
}

export interface HistoryEvent {
  action: "create" | "update" | "revoke"; result_code: string | null; comment: string | null;
  judged_by_name: string; judged_at: string; version: number; evidence: Record<string, unknown> | null;
}

// ---- 아래는 화면을 먼저 만든 API (백엔드 미구현, 계약 제안: docs/ui-preview.md) ----

/** GET /api/projects/{code}/judgments — 프로젝트 판정 기록 목록 (판정 이력 탭) */
export interface JudgmentLogRow {
  target_key: string; attrs: Record<string, unknown>;
  /** 판정 단계 코드 (기본 단계는 "main", meta.stages의 code) */
  stage: string;
  action: HistoryEvent["action"]; result_code: string | null; comment: string | null;
  judged_by_name: string; judged_at: string; version: number;
}

/** GET /api/projects/{code}/members */
export interface Member { emp_no: string; name: string; dept: string | null; role: Role; added_at: string }

/** GET /api/projects/{code}/access-requests?status=pending */
export interface AccessRequestRow {
  id: number; emp_no: string; name: string; dept: string | null;
  requested_role: "viewer" | "judge"; reason: string | null; requested_at: string;
}

/** GET /api/projects/{code}/batches — 배치 작업별 최근 실행 */
export interface BatchRun {
  status: "queued" | "running" | "success" | "failed" | "skipped";
  started_at: string | null; finished_at: string | null; triggered_by: string | null; error: string | null;
}
export interface BatchJobStatus { job: string; cron: string; last_run: BatchRun | null }

// ---- 관리자 화면 (/admin). 백엔드 app/core/admin.py의 응답 모델과 같다 ----

/** GET /api/admin/users */
export interface AdminUser {
  emp_no: string; name: string; dept: string | null; is_admin: boolean; is_active: boolean;
  last_login_at: string | null; roles: Record<string, Role>;
}
/** GET /api/admin/projects */
export interface AdminProject {
  code: string; name: string; category: string | null; refresh_mode: "realtime" | "daily"; is_active: boolean;
  members: number; managers: string[]; pending_requests: number;
  last_batch_status: string | null; last_batch_at: string | null;
}
/** GET /api/admin/batch-runs */
export interface AdminBatchRun {
  id: number; project: string | null; job: string; status: string; started_at: string; finished_at: string | null;
  rows: number | null; data_as_of: string | null; error: string | null;
}
/** GET /api/admin/usage?days= (프로젝트 × 일) */
export interface AdminUsage {
  day: string; project: string; active_users: number; requests: number; judgments: number;
  avg_ms: number | null; p95_ms: number | null; errors: number;
}
/** GET /api/admin/connectors */
export interface ConnectorHealth { source: string; ok: boolean; reason?: string | null }
/** GET /api/admin/audit-logs */
export interface AuditLogRow {
  id: number; ts: string; actor_emp_no: string | null; actor_name: string | null; action: string;
  target: Record<string, unknown> | null; detail: Record<string, unknown> | null;
}

// ---- 공지사항·VOC. 백엔드 app/core/board.py와 같다 ----

/** GET /api/notices — 고정 공지 먼저, 그다음 최근 순 */
export interface Notice {
  id: number; title: string; body: string; pinned: boolean; author_name: string; created_at: string; updated_at: string | null;
}
export interface NoticeIn { title: string; body: string; pinned: boolean }

export type VocCategory = "bug" | "improve" | "question" | "etc";
export type VocStatus = "open" | "in_progress" | "done" | "rejected";
/** GET /api/vocs */
export interface Voc {
  id: number; project: string; category: VocCategory; title: string; body: string; status: VocStatus;
  author_name: string; author_emp_no: string; created_at: string;
  reply: string | null; replied_by_name: string | null; replied_at: string | null;
}
export interface VocIn { category: VocCategory; title: string; body: string }
export interface VocUpdateIn { status: VocStatus; reply: string | null }
