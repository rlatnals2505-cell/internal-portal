// UI 미리보기용 가짜 API. mode=mock 빌드에서만 번들에 들어간다 (lib/api.ts의 send 참조).
// - 데이터: scripts/export_mock.py가 백엔드 fakes.py에서 뽑은 JSON (응답 모양이 실제 API와 같다).
// - 판정·권한 요청·멤버 변경은 브라우저 localStorage에만 저장된다. MockBanner의 [초기화]로 되돌린다.
// - 아직 백엔드에 없는 API(판정 이력 목록, 멤버, 권한 요청 목록, 배치 상태)도 여기서 먼저 흉내 낸다.
//   계약은 docs/ui-preview.md에 정리했고, 백엔드 구현 시 이 파일의 응답 모양을 기준으로 맞춘다.
import { ExportError, exportHistory, exportItems } from "@/mocks/exportItems";
import { DEFAULT_STAGE, FINALIZE, stageKey, stageOfKey, stageView } from "@/mocks/stages";
import { localDate } from "@/lib/urlState";
import type {
  AccessRequestRow, AdminBatchRun, Dashboard, AdminProject, AdminUsage, AdminUser, AuditLogRow, BatchJobStatus, ConnectorHealth,
  HistoryEvent, ItemDetail, JudgmentLogRow, JudgmentState, Me, Member, Notice, NoticeIn, ProjectMeta, ProjectSummary, Role,
  Voc, VocIn, VocUpdateIn,
} from "@/lib/types";

/** 일반 빌드에 mock이 섞였는지 검사하는 표식 (scripts/check-no-mock.mjs). */
export const MOCK_MARKER = "__PORTAL_UI_PREVIEW_MOCK__";

// ---------------------------------------------------------------- 데이터
type Row = Record<string, unknown> & { target_key: string };

interface Bundle {
  exported_at: string;
  data_as_of: string | null;
  category: string | null;
  jobs: { job: string; cron: string }[];
  meta: ProjectMeta;
  rows: Row[];
  detail_samples: string[];
  sample_match?: string[]; // 표본을 고를 때 값이 같아야 하는 컬럼 (프로젝트 fakes.py의 MOCK_SAMPLE_MATCH)
  dashboard?: Dashboard; // 대시보드형 프로젝트: 기본 기간의 화면 데이터 (rows는 비어 있다)
  /** 판정 단계별 목록·상세 표본 (meta.stages). 상세 파일: detail_<단계>_<i>.json */
  stages?: Record<string, { rows: Row[]; detail_samples: string[]; sample_match?: string[] }>;
}

const bundles: Record<string, Bundle> = Object.fromEntries(
  Object.entries(import.meta.glob<Bundle>("./data/*/bundle.json", { eager: true, import: "default" }))
    .map(([path, b]): [string, Bundle] => [path.split("/")[2], b]),
);
const detailLoaders = import.meta.glob<ItemDetail>("./data/*/detail_*.json", { import: "default" });

/** 권한 요청 화면을 보여 주기 위한, 목록에만 있는 예시 프로젝트 */
const EXTRA_PROJECTS: ProjectSummary[] = [
  { code: "spc_monitor", name: "SPC Monitor (예시)", category: "공정", refresh_mode: "realtime", role: null,
    data_as_of: null, unjudged: null },
];

const PEOPLE = [
  { emp_no: "100002", name: "김민준", dept: "평가1팀" },
  { emp_no: "100003", name: "이서연", dept: "평가1팀" },
  { emp_no: "100004", name: "박지호", dept: "평가2팀" },
  { emp_no: "100005", name: "최유진", dept: "품질팀" },
  { emp_no: "100006", name: "정하늘", dept: "공정기술팀" },
];
const ME = { emp_no: "100001", name: "미리보기 사용자", dept: "품질팀" };
/** 관리자 화면 사용자 목록에만 나오는 사람 (어느 프로젝트에도 속하지 않음) */
const OTHERS = [
  { emp_no: "100007", name: "한도윤", dept: "평가2팀" },
  { emp_no: "100008", name: "오세린", dept: "공정기술팀" },
  { emp_no: "100009", name: "윤태호", dept: "설비팀" },
  { emp_no: "100010", name: "장미래", dept: "품질팀" },
  { emp_no: "100011", name: "서지안", dept: "평가1팀" },
];

// 내보낸 시각 기준의 날짜를 오늘 기준으로 옮긴다 → 언제 열어도 기본 기간 안에 데이터가 보인다.
const ISO = /^\d{4}-\d{2}-\d{2}T/;
function shiftDates<T>(value: T, deltaMs: number): T {
  if (typeof value === "string" && ISO.test(value)) return new Date(Date.parse(value) + deltaMs).toISOString() as T;
  if (Array.isArray(value)) return value.map((v) => shiftDates(v, deltaMs)) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shiftDates(v, deltaMs)])) as T;
  }
  return value;
}

/** 날짜만 있는 값(YYYY-MM-DD, 대시보드 일자)은 하루 단위로 옮긴다 */
const DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/;
function shiftDays<T>(value: T, days: number): T {
  if (!days) return value;
  if (typeof value === "string" && DAY_ONLY.test(value)) {
    return new Date(Date.parse(`${value}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10) as T;
  }
  if (Array.isArray(value)) return value.map((v) => shiftDays(v, days)) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shiftDays(v, days)])) as T;
  }
  return value;
}

const projects = Object.fromEntries(Object.entries(bundles).map(([code, b]): [string, Bundle & { delta: number }] => {
  const delta = Date.now() - Date.parse(b.exported_at);
  const days = Math.round(delta / 86_400_000);
  const dashboard = b.dashboard && shiftDays(shiftDates(b.dashboard, delta), days);
  // 날짜만 있는 값(예: 수율 예정일)도 하루 단위로 옮긴다
  const shiftRows = (rows: Row[]) => shiftDays(shiftDates(rows, delta), days);
  const stages = b.stages && Object.fromEntries(Object.entries(b.stages).map(([k, v]) => [k, { ...v, rows: shiftRows(v.rows) }]));
  return [code, { ...b, delta, dashboard, stages, rows: shiftRows(b.rows), data_as_of: shiftDates(b.data_as_of, delta) }];
}));

/** 단계의 목록·상세 표본·meta (기본 단계는 bundle 자체) */
function stageData(code: string, stage: string) {
  const p = projects[code];
  const st = stage === DEFAULT_STAGE ? undefined : p.stages?.[stage];
  if (stage !== DEFAULT_STAGE && !st) throw notFound();
  return {
    rows: st?.rows ?? p.rows, samples: st?.detail_samples ?? p.detail_samples, match: st?.sample_match ?? p.sample_match,
    meta: stageView(p.meta, stage), prefix: st ? `${stage}_` : "",
  };
}
const isDashboard = (code: string) => projects[code]?.meta.kind === "dashboard";

/** 상세 표본 고르기: match 컬럼(없으면 모든 글자 컬럼) 값이 가장 많이 같은 표본 → 같으면 키 해시로 고정 */
function pickSample(rows: Row[], samples: string[], key: string, match: string[] = []): number {
  const own = samples.indexOf(key);
  if (own >= 0) return own;
  const row = rows.find((r) => r.target_key === key);
  const score = (s: string) => {
    const sr = rows.find((r) => r.target_key === s);
    if (!row || !sr) return 0;
    // match 컬럼은 앞쪽일수록 중요하다 (예: 자동판정 결과 > 영향공정): 앞 컬럼 하나가 뒤 컬럼 전부보다 무겁게
    const cols = match.length ? match : Object.keys(row).filter((k) => k !== "target_key" && typeof row[k] === "string");
    return cols.reduce((s, k, i) => s + (row[k] === sr[k] ? 2 ** (cols.length - i) : 0), 0);
  };
  const scores = samples.map(score);
  const best = Math.max(...scores);
  const candidates = samples.map((_, i) => i).filter((i) => scores[i] === best);
  return candidates[hash(key) % candidates.length];
}

// ---------------------------------------------------------------- 상태 (localStorage)
export type Persona = Role | "none" | "admin";

interface UserState { emp_no: string; name: string; dept: string | null; is_admin: boolean; is_active: boolean; last_login_at: string | null }

interface JudgmentEvent extends HistoryEvent { target_key: string }
interface BatchRunState { job: string; status: "queued" | "success" | "failed"; requested_at: number; by: string | null }

interface State {
  persona: Persona;
  events: Record<string, JudgmentEvent[]>; // project → 모든 판정 이벤트(오래된 순)
  members: Record<string, Member[]>;
  requests: Record<string, AccessRequestRow[]>;
  batches: Record<string, BatchRunState[]>;
  prefs: Record<string, unknown>;
  users: UserState[];
  audit: AuditLogRow[]; // 최근 순
  notices: (Notice & { active: boolean })[];
  vocs: Voc[]; // 최근 순
  /** VOC 예시 판. 메뉴 묶음 통합(2) 전에 저장된 상태면 예시를 다시 만든다. */
  vocSeed?: number;
  nextId: number;
}

const STORAGE_KEY = "portal-ui-preview-v1";

/** 같은 입력이면 같은 결과 (화면을 열 때마다 바뀌지 않게) */
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

const iso = (ms: number) => new Date(ms).toISOString();
const HOUR = 3_600_000;

function seedState(): State {
  const now = Date.now();
  const s: State = {
    persona: "manager", events: {}, members: {}, requests: {}, batches: {}, prefs: {}, users: [], audit: [], notices: [], vocs: [], nextId: 1,
  };
  for (const [code, p] of Object.entries(projects)) {
    const r = rng(hash(code));
    const codes = p.meta.result_codes.map((c) => c.code);
    const events: JudgmentEvent[] = [];
    // 약 40%는 이미 판정됨, 그중 일부는 수정 이력이 있다
    for (const row of p.rows) {
      if (r() > 0.4) continue;
      const who = PEOPLE[Math.floor(r() * 3)];
      const at = now - (2 + r() * 300) * HOUR;
      const first = codes[r() < 0.75 ? 0 : Math.floor(r() * codes.length)];
      events.push({ target_key: row.target_key, action: "create", result_code: first, comment: null,
        judged_by_name: who.name, judged_at: iso(at), version: 1, evidence: null });
      if (r() < 0.2) {
        const second = codes[(codes.indexOf(first) + 1) % codes.length];
        events.push({ target_key: row.target_key, action: "update", result_code: second,
          comment: "재측정 결과 반영", judged_by_name: PEOPLE[3].name, judged_at: iso(at + (1 + r() * 20) * HOUR),
          version: 2, evidence: null });
      }
    }
    events.sort((a, b) => a.judged_at.localeCompare(b.judged_at));
    s.events[code] = events;
    s.members[code] = PEOPLE.slice(0, 4).map((u, i) => ({
      ...u, role: (["manager", "judge", "judge", "viewer"] as Role[])[i], added_at: iso(now - (90 - i * 10) * 24 * HOUR),
    }));
    s.requests[code] = [
      { id: s.nextId++, ...PEOPLE[4], requested_role: "judge", reason: "신규 제품 평가 담당",
        requested_at: iso(now - 5 * HOUR) },
    ];
    s.batches[code] = p.jobs.map((j) => ({ job: j.job, status: "success", requested_at: now - 6 * HOUR, by: null }));
  }
  seedAdmin(s, now);
  seedBoard(s, now);
  dropJudgment(s);
  return s;
}

/** 대시보드형 프로젝트에는 판정 기록과 '판정' 역할이 없다 (멤버·권한 요청은 조회로 바꾼다) */
function dropJudgment(s: State) {
  for (const code of Object.keys(projects)) {
    if (!isDashboard(code)) continue;
    s.events[code] = [];
    for (const m of s.members[code] ?? []) if (m.role === "judge") m.role = "viewer";
    for (const q of s.requests[code] ?? []) if (q.requested_role === "judge") q.requested_role = "viewer";
  }
}

/** 공지사항과 VOC 예시 */
function seedBoard(s: State, now: number) {
  const admin = s.users.find((u) => u.emp_no === "100005") ?? { name: "관리자" };
  s.notices = [
    { title: "정기 점검 안내 (12/13 토 22:00~24:00)", pinned: true, h: 20,
      body: "DB 서버 정기 점검으로 12월 13일(토) 22시부터 24시까지 포털을 사용할 수 없습니다.\n점검 중 저장하지 못한 판정은 점검 후 다시 저장해 주세요." },
    { title: "변경점 관리 화면 오픈", pinned: false, h: 70,
      body: "변경점 관리 프로젝트가 추가되었습니다.\n팝업에서 변경 전/후 스캐터, 박스, 통계 요약(t-test)을 한 번에 볼 수 있습니다.\n불편한 점은 VOC 메뉴(또는 상단바 '전체 VOC')에 남겨 주세요." },
    { title: "판정 포털 사용 안내", pinned: false, h: 400,
      body: "판정 팝업에서 이전·다음 항목으로 넘기며 판정할 수 있습니다.\n권한이 필요하면 홈 화면 아래에서 요청하세요." },
  ].map((n) => ({ id: s.nextId++, title: n.title, body: n.body, pinned: n.pinned, author_name: admin.name,
    created_at: iso(now - n.h * HOUR), updated_at: null, active: true }));
  seedVocs(s, now);
}

const VOC_SEED = 2;
type VocSeed = [code: string, v: VocIn, status: Voc["status"], reply: string | null, who: number, hoursAgo: number];

/** VOC 예시: 메뉴 묶음마다 몇 건을 여러 메뉴에 나눠 둔다 (같은 글이 메뉴마다 반복되지 않게) */
function seedVocs(s: State, now: number) {
  const seed: VocSeed[] = [
    ["change_point", { category: "improve", title: "통계 요약표를 엑셀로 내려받고 싶습니다",
      body: "보고서에 붙여 넣을 때 표를 다시 입력하고 있습니다. 복사나 내려받기가 있으면 좋겠습니다." }, "open", null, 2, 6],
    ["change_point", { category: "bug", title: "팝업에서 범례를 바꾸면 확대가 풀립니다",
      body: "스캐터를 확대한 상태에서 범례 기준을 장비로 바꾸면 확대 범위가 처음으로 돌아갑니다." }, "in_progress",
      "확인했습니다. 다음 배포에서 확대 상태를 유지하도록 고치겠습니다.", 1, 30],
    ["change_point", { category: "question", title: "변경 전후 비교 기간은 며칠인가요?", body: "기간을 바꿀 수 있는지도 궁금합니다." }, "done",
      "변경 시점 앞뒤 14일입니다. 기간 변경은 담당자에게 요청해 주세요.", 3, 120],
    ["auto_beta", { category: "improve", title: "장비별로 걸러 볼 수 있으면 좋겠습니다",
      body: "AutoB 대시보드에서 특정 장비만 골라 추이를 보고 싶습니다." }, "open", null, 0, 4],
    ["auto_gamma", { category: "bug", title: "추이 그래프의 날짜 글자가 겹칩니다",
      body: "기간을 90일로 넓히면 아래 날짜 글자가 겹쳐서 읽기 어렵습니다." }, "in_progress",
      "재현했습니다. 기간이 길면 주 단위로 표시하도록 바꾸겠습니다.", 4, 50],
    ["auto_alpha", { category: "question", title: "자동화율 계산 기준이 궁금합니다",
      body: "수동 처리 후 자동으로 다시 돌린 건도 자동으로 세나요?" }, "done",
      "마지막 처리 기준입니다. 수동 처리가 한 번이라도 있으면 수동으로 셉니다.", 2, 160],
    ["idx_a", { category: "improve", title: "월별 비용 표를 엑셀로 내려받고 싶습니다",
      body: "월간 보고에 쓰려고 매번 화면을 캡처하고 있습니다." }, "open", null, 1, 10],
    ["idx_f", { category: "bug", title: "지수F가 음수로 보이는 항목이 있습니다",
      body: "평균이 규격 밖에 있는 항목이 음수로 나옵니다. 계산이 맞는지 확인 부탁드립니다." }, "in_progress",
      "평균이 규격을 벗어나면 Cpk는 음수가 맞습니다. 화면에 설명을 붙이겠습니다.", 3, 70],
    ["idx_d", { category: "question", title: "지수D는 언제 갱신되나요?", body: "아침 회의 전에 최신 값인지 알고 싶습니다." }, "done",
      "매일 06:00에 갱신합니다. 화면 오른쪽 위 '데이터 기준 시각'에서 확인할 수 있습니다.", 0, 200],
    ["idx_e", { category: "etc", title: "메뉴 이름을 '지수 E'로 띄어 써 주세요", body: "다른 시스템은 띄어 씁니다." }, "rejected",
      "보고서 양식과 맞추기 위해 지금 이름을 유지합니다.", 4, 260],
  ];
  s.vocs = seed.filter(([code]) => projects[code]).map(([code, v, status, reply, who, h]) => ({
    id: s.nextId++, project: code, ...v, status, author_name: PEOPLE[who].name, author_emp_no: PEOPLE[who].emp_no,
    created_at: iso(now - h * HOUR), reply, replied_by_name: reply ? PEOPLE[0].name : null,
    replied_at: reply ? iso(now - (h - 2) * HOUR) : null,
  })).sort((x, y) => y.created_at.localeCompare(x.created_at));
  s.vocSeed = VOC_SEED;
}

/** 관리자 화면용: 사용자 목록과 감사 로그 */
function seedAdmin(s: State, now: number) {
  const r = rng(hash("admin"));
  s.users = [ME, ...PEOPLE, ...OTHERS].map((u, i) => ({
    ...u, is_admin: i === 0 || u.emp_no === "100005", is_active: u.emp_no !== "100010",
    last_login_at: u.emp_no === "100011" ? null : iso(now - (i === 0 ? 0.2 : r() * 240) * HOUR),
  }));
  const audit: Omit<AuditLogRow, "id">[] = [];
  for (const u of s.users) {
    if (!u.last_login_at) continue;
    for (let k = 0; k < 3; k++) {
      audit.push({ ts: iso(Date.parse(u.last_login_at) - k * 26 * HOUR), actor_emp_no: u.emp_no, actor_name: u.name,
        action: "login", target: { emp_no: u.emp_no }, detail: null });
    }
  }
  const admin = s.users[4];
  audit.push(
    { ts: iso(now - 50 * HOUR), actor_emp_no: admin.emp_no, actor_name: admin.name, action: "access_approved",
      target: { project: Object.keys(projects)[0] ?? "", emp_no: "100004" }, detail: { role: "viewer" } },
    { ts: iso(now - 120 * HOUR), actor_emp_no: admin.emp_no, actor_name: admin.name, action: "active_set",
      target: { emp_no: "100010" }, detail: { is_active: false } },
    { ts: iso(now - 300 * HOUR), actor_emp_no: "100001", actor_name: ME.name, action: "admin_set",
      target: { emp_no: "100005" }, detail: { is_admin: true } },
  );
  audit.sort((a, b) => b.ts.localeCompare(a.ts));
  s.audit = audit.map((a) => ({ ...a, id: s.nextId++ }));
}

function load(): State {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      // 미리보기를 다시 빌드해 프로젝트가 늘었으면, 저장된 상태에 없는 프로젝트만 새로 채운다
      const saved = JSON.parse(raw) as State;
      const fresh = seedState();
      for (const code of Object.keys(projects)) {
        if (saved.events[code]) continue;
        saved.events[code] = fresh.events[code];
        saved.members[code] = fresh.members[code];
        saved.requests[code] = fresh.requests[code].map((q) => ({ ...q, id: saved.nextId++ }));
        saved.batches[code] = fresh.batches[code];
      }
      // 없어진 프로젝트(예: 삭제한 yield_scatter)의 저장 상태는 버린다
      const known = new Set([...Object.keys(projects), ...EXTRA_PROJECTS.map((p) => p.code)]);
      for (const part of [saved.events, saved.members, saved.requests, saved.batches]) {
        for (const code of Object.keys(part)) if (!known.has(code)) delete part[code];
      }
      if (!saved.users) { // 관리자 화면 이전에 저장된 상태
        seedAdmin(saved, Date.now());
      }
      if (!saved.notices) seedBoard(saved, Date.now()); // 공지사항·VOC 이전에 저장된 상태
      else if (saved.vocSeed !== VOC_SEED) seedVocs(saved, Date.now()); // 메뉴마다 반복되던 VOC 예시 정리
      dropJudgment(saved); // 판정형이던 메뉴가 대시보드형으로 바뀐 경우
      return saved;
    }
  } catch {
    /* 저장소를 못 쓰는 환경이면 메모리에만 둔다 */
  }
  return seedState();
}

let state = load();
const listeners = new Set<() => void>();

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* 무시 */
  }
  listeners.forEach((l) => l());
}

export function getPersona(): Persona {
  return state.persona;
}
export function setPersona(p: Persona) {
  state.persona = p;
  save();
}
export function resetMock() {
  state = seedState();
  save();
}
export function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

// ---------------------------------------------------------------- 판정 계산
function current(code: string): Map<string, JudgmentEvent> {
  const m = new Map<string, JudgmentEvent>();
  for (const e of state.events[code] ?? []) {
    if (e.action === "revoke") m.delete(e.target_key);
    else m.set(e.target_key, e);
  }
  return m;
}

const toState = (e: JudgmentEvent): JudgmentState => ({
  result_code: e.result_code ?? "", comment: e.comment, judged_by_name: e.judged_by_name, judged_at: e.judged_at,
  version: e.version,
});

function lastVersion(code: string, key: string): number {
  const all = (state.events[code] ?? []).filter((e) => e.target_key === key);
  return all.length ? all[all.length - 1].version : 0;
}

function parseKey(key: string): Record<string, string> {
  return Object.fromEntries(key.split("|").map((kv) => {
    const [k, v] = kv.split("=");
    return [k.toLowerCase(), v];
  }));
}

function roleIn(code: string): Role | null {
  if (!projects[code]) return null;
  if (state.persona === "admin") return "manager"; // 관리자는 모든 프로젝트에서 담당자 권한 (백엔드 AuthUser.role_in과 같음)
  if (state.persona === "judge" && isDashboard(code)) return "viewer"; // 대시보드형에는 판정 역할이 없다
  return state.persona === "none" ? null : state.persona;
}

const RANK: Record<Role, number> = { viewer: 1, judge: 2, manager: 3 };

// ---------------------------------------------------------------- HTTP 흉내
class HttpError extends Error {
  status: number;
  code: string;
  detail: Record<string, unknown>;
  constructor(status: number, code: string, message: string, detail: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

const notFound = () => new HttpError(404, "NOT_FOUND", "요청한 항목을 찾을 수 없습니다.");

function need(code: string, min: Role) {
  if (!projects[code]) throw notFound();
  const role = roleIn(code);
  if (!role || RANK[role] < RANK[min]) {
    throw new HttpError(403, "FORBIDDEN", "권한이 없습니다.", { project: code, required: min });
  }
}

type Handler = (m: { params: Record<string, string>; query: URLSearchParams; body: unknown }) => unknown;
const routes: [string, RegExp, Handler][] = [];
function route(method: string, pattern: string, h: Handler) {
  const re = new RegExp(`^${pattern.replace(/:(\w+)/g, "(?<$1>[^/]+)")}$`);
  routes.push([method, re, h]);
}

route("GET", "/api/me", (): Me => {
  const roles: Record<string, Role> = {};
  for (const c of Object.keys(projects)) {
    const r = roleIn(c);
    if (r) roles[c] = r;
  }
  return { ...ME, is_admin: state.persona === "admin", roles };
});

route("GET", "/api/projects", (): ProjectSummary[] => [
  ...Object.entries(projects).map(([code, p]) => {
    const judged = current(code);
    return {
      code, name: p.meta.name, category: p.category, refresh_mode: p.meta.refresh_mode, kind: p.meta.kind,
      role: roleIn(code), data_as_of: p.data_as_of,
      unjudged: isDashboard(code) ? null : p.rows.filter((r) => !judged.has(r.target_key)).length,
    };
  }),
  ...EXTRA_PROJECTS,
]);

route("GET", "/api/projects/:code/meta", ({ params }) => {
  need(params.code, "viewer");
  return projects[params.code].meta;
});

// 대시보드형: 미리보기는 기본 기간 데이터 하나뿐이라 기간을 바꿔도 같은 화면을 돌려준다
route("GET", "/api/projects/:code/dashboard", ({ params }) => {
  need(params.code, "viewer");
  const d = projects[params.code]?.dashboard;
  if (!d) throw notFound();
  return d;
});

route("GET", "/api/projects/:code/items", ({ params, query }) => {
  need(params.code, "viewer");
  if (isDashboard(params.code)) throw notFound();
  const p = projects[params.code];
  const rows = itemRows(params.code, query);
  const by_code: Record<string, number> = {};
  for (const r of rows) if (r.judgment) by_code[r.judgment.result_code] = (by_code[r.judgment.result_code] ?? 0) + 1;
  return {
    data_as_of: p.data_as_of, rows,
    summary: { total: rows.length, unjudged: rows.filter((r) => !r.judgment).length, by_code },
  };
});

// 엑셀 내보내기: 백엔드 app/core/export.py와 같은 규칙(허용 목록·좁히기·검색·정렬·10,000행·수식 주입 방지·KST·감사 기록)
route("GET", "/api/projects/:code/items/export", ({ params, query }) => {
  need(params.code, "viewer");
  if (isDashboard(params.code)) throw notFound();
  const meta = stageView(projects[params.code].meta, query.get("stage") || DEFAULT_STAGE);
  let out: ReturnType<typeof exportItems>;
  try {
    out = exportItems(meta, itemRows(params.code, query), query, ME);
  } catch (e) {
    if (e instanceof ExportError) throw new HttpError(422, "VALIDATION_ERROR", e.message);
    throw e;
  }
  const { blob, name, rows } = out;
  audit("export_items", { project: params.code }, { filters: Object.fromEntries(query), rows });
  return new Response(blob, { status: 200, headers: {
    "Content-Type": blob.type,
    "Content-Disposition": `attachment; filename="export.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}`,
  } });
});

function itemRows(code: string, query: URLSearchParams) {
  const p = projects[code];
  const stage = query.get("stage") || DEFAULT_STAGE;
  const sd = stageData(code, stage);
  const dateCol = sd.meta.columns.find((c) => c.kind === "date")?.name;
  const from = query.get("from");
  const to = query.get("to");
  const judged = current(code);
  const stages = p.meta.stages?.length ? [DEFAULT_STAGE, ...p.meta.stages.map((s) => s.code)] : [];
  const rows = sd.rows
    .filter((r) => {
      if (!dateCol) return true;
      const d = String(r[dateCol] ?? "").slice(0, 10); // 날짜 비교는 UTC 날짜 기준 (실제 쿼리와 같은 방식)
      return (!from || d >= from) && (!to || d < to);
    })
    .map((r) => {
      const e = judged.get(r.target_key);
      const row: Row & { judgment: ReturnType<typeof toState> | null } = { ...r, judgment: e ? toState(e) : null };
      if (stages.length) { // 같은 대상의 단계별 판정 (백엔드 core와 같다)
        row.stage_judgments = Object.fromEntries(stages.map((st) => {
          const se = judged.get(stageKey(p.meta, r, st));
          return [st, se ? toState(se) : null];
        }));
      }
      return row;
    });
  const labels = Object.fromEntries(p.meta.result_codes.map((c) => [c.code, c.label]));
  FINALIZE[code]?.(rows, stage, labels, localDate(new Date()));
  return rows;
}

route("GET", "/api/projects/:code/items/detail", async ({ params, query }) => {
  need(params.code, "viewer");
  const p = projects[params.code];
  const key = query.get("key") ?? "";
  const sd = stageData(params.code, stageOfKey(p.meta, key)); // 판정 단계 키(…|STAGE=YIELD)면 그 단계 표본
  if (!sd.rows.some((r) => r.target_key === key)) throw notFound();
  // 상세 표본 몇 개를 항목마다 돌려 쓴다 (표본 자신은 원래 데이터)
  const idx = pickSample(sd.rows, sd.samples, key, sd.match);
  const loader = detailLoaders[`./data/${params.code}/detail_${sd.prefix}${idx}.json`];
  // 날짜 맞추기: 오늘 기준으로 옮기고, 표본 행과 이 행의 기준 날짜(첫 날짜 컬럼) 차이만큼 더 옮긴다
  // → 시간축 그래프에서 변경 시점 같은 기준선이 이 항목의 날짜에 놓인다
  const dateCol = sd.meta.columns.find((c) => c.kind === "date")?.name;
  const at = (k: string) => Date.parse(String(sd.rows.find((r) => r.target_key === k)?.[dateCol ?? ""] ?? ""));
  const align = dateCol ? at(key) - at(sd.samples[idx]) : 0;
  const sample = shiftDates(await loader(), p.delta + (Number.isFinite(align) ? align : 0));
  const e = current(params.code).get(key);
  return {
    ...sample, target_key: key, attrs: parseKey(key), data_as_of: p.data_as_of,
    judgment: e ? toState(e) : null, version: e ? e.version : 0,
  };
});

route("POST", "/api/projects/:code/judgments", ({ params, body }) => {
  need(params.code, "judge");
  const b = body as { key: string; result_code: string; comment?: string | null; expected_version: number;
    query_context?: Record<string, unknown> | null };
  const meta = projects[params.code].meta;
  if (!meta.result_codes.some((c) => c.code === b.result_code)) {
    throw new HttpError(422, "VALIDATION_ERROR", "입력값을 확인해 주세요.");
  }
  const latest = lastVersion(params.code, b.key);
  if (b.expected_version !== latest) {
    const cur = current(params.code).get(b.key);
    throw new HttpError(409, "JUDGMENT_CONFLICT", "다른 사용자가 먼저 판정했습니다.",
      { latest: cur ? toState(cur) : null });
  }
  const ev: JudgmentEvent = {
    target_key: b.key, action: latest ? "update" : "create", result_code: b.result_code, comment: b.comment ?? null,
    judged_by_name: ME.name, judged_at: iso(Date.now()), version: latest + 1,
    evidence: { query_context: b.query_context ?? null },
  };
  state.events[params.code].push(ev);
  save();
  return toState(ev);
});

route("GET", "/api/projects/:code/judgments/history", ({ params, query }) => {
  need(params.code, "viewer");
  const key = query.get("key");
  return (state.events[params.code] ?? []).filter((e) => e.target_key === key).reverse()
    .map((e): HistoryEvent => ({
      action: e.action, result_code: e.result_code, comment: e.comment, judged_by_name: e.judged_by_name,
      judged_at: e.judged_at, version: e.version, evidence: e.evidence,
    }));
});

/** 판정 이력 목록 (백엔드 core/api.py _log_query와 같은 규칙): from·to = KST 날짜, to는 그 날 0시 전까지 */
function judgmentLog(code: string, query: URLSearchParams, limit: number): JudgmentLogRow[] {
  const meta = projects[code].meta;
  const from = query.get("from");
  const to = query.get("to");
  const rc = query.get("result_code");
  const stage = query.get("stage");
  const by = query.get("judged_by")?.trim().toLowerCase();
  const q = query.get("q")?.trim().toUpperCase();
  if (rc && !meta.result_codes.some((c) => c.code === rc)) throw new HttpError(422, "VALIDATION_ERROR", "판정 결과 값을 확인해 주세요.");
  if (stage && stage !== DEFAULT_STAGE && !meta.stages?.some((s) => s.code === stage)) {
    throw new HttpError(422, "VALIDATION_ERROR", `판정 단계를 찾을 수 없습니다: ${stage}`);
  }
  const kstDay = (isoUtc: string) => new Date(Date.parse(isoUtc) + 9 * 3600_000).toISOString().slice(0, 10);
  return (state.events[code] ?? [])
    .filter((e) => {
      const d = kstDay(e.judged_at);
      if (from && d < from) return false;
      if (to && d >= to) return false;
      if (rc && e.result_code !== rc) return false;
      if (stage && stageOfKey(meta, e.target_key) !== stage) return false;
      if (by && !e.judged_by_name.toLowerCase().includes(by)) return false;
      if (q && !e.target_key.includes(q)) return false;
      return true;
    })
    .slice().reverse().slice(0, limit)
    .map((e) => ({
      target_key: e.target_key, attrs: parseKey(e.target_key), stage: stageOfKey(meta, e.target_key), action: e.action,
      result_code: e.result_code, comment: e.comment, judged_by_name: e.judged_by_name, judged_at: e.judged_at,
      version: e.version,
    }));
}

route("GET", "/api/projects/:code/judgments", ({ params, query }): JudgmentLogRow[] => {
  need(params.code, "viewer");
  return judgmentLog(params.code, query, 500);
});

route("GET", "/api/projects/:code/history/export", ({ params, query }) => {
  need(params.code, "viewer");
  if (isDashboard(params.code)) throw notFound();
  let out: ReturnType<typeof exportHistory>;
  try {
    out = exportHistory(projects[params.code].meta, judgmentLog(params.code, query, 10_001), query, ME);
  } catch (e) {
    if (e instanceof ExportError) throw new HttpError(422, "VALIDATION_ERROR", e.message);
    throw e;
  }
  const { blob, name, rows } = out;
  audit("export_history", { project: params.code }, { filters: Object.fromEntries(query), rows });
  return new Response(blob, { status: 200, headers: {
    "Content-Type": blob.type,
    "Content-Disposition": `attachment; filename="export.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}`,
  } });
});

route("POST", "/api/projects/:code/access-requests", ({ params, body }) => {
  if (!projects[params.code] && !EXTRA_PROJECTS.some((p) => p.code === params.code)) throw notFound();
  const b = body as { requested_role: "viewer" | "judge"; reason?: string | null };
  (state.requests[params.code] ??= []).push({
    id: state.nextId++, ...ME, requested_role: b.requested_role, reason: b.reason ?? null, requested_at: iso(Date.now()),
  });
  save();
  return { ok: true };
});

route("GET", "/api/projects/:code/access-requests", ({ params }) => {
  need(params.code, "manager");
  return state.requests[params.code] ?? [];
});

route("POST", "/api/projects/:code/access-requests/:id/decide", ({ params, body }) => {
  need(params.code, "manager");
  const list = state.requests[params.code] ?? [];
  const req = list.find((r) => r.id === Number(params.id));
  if (!req) throw notFound();
  state.requests[params.code] = list.filter((r) => r !== req);
  if ((body as { decision: string }).decision === "approved") {
    const members = state.members[params.code];
    const m = members.find((x) => x.emp_no === req.emp_no);
    if (m) m.role = req.requested_role;
    else members.push({ emp_no: req.emp_no, name: req.name, dept: req.dept, role: req.requested_role, added_at: iso(Date.now()) });
  }
  save();
  return { ok: true };
});

route("GET", "/api/projects/:code/members", ({ params }) => {
  need(params.code, "manager");
  return state.members[params.code] ?? [];
});

route("PUT", "/api/projects/:code/members/:emp", ({ params, body }) => {
  need(params.code, "manager");
  const m = state.members[params.code]?.find((x) => x.emp_no === params.emp);
  if (!m) throw notFound();
  m.role = (body as { role: Role }).role;
  save();
  return { ok: true };
});

route("DELETE", "/api/projects/:code/members/:emp", ({ params }) => {
  need(params.code, "manager");
  state.members[params.code] = (state.members[params.code] ?? []).filter((x) => x.emp_no !== params.emp);
  save();
  return { ok: true };
});

route("GET", "/api/projects/:code/batches", ({ params }): BatchJobStatus[] => {
  need(params.code, "manager");
  const now = Date.now();
  return projects[params.code].jobs.map((j) => {
    const runs = (state.batches[params.code] ?? []).filter((r) => r.job === j.job);
    const last = runs[runs.length - 1];
    if (!last) return { job: j.job, cron: j.cron, last_run: null };
    // 재실행 요청은 20초 뒤 완료된 것처럼 보여 준다
    const done = last.status !== "queued" || now - last.requested_at > 20_000;
    return {
      job: j.job, cron: j.cron,
      last_run: {
        status: done ? (last.status === "queued" ? "success" : last.status) : now - last.requested_at > 5_000 ? "running" : "queued",
        started_at: iso(last.requested_at + 5_000), finished_at: done ? iso(last.requested_at + 20_000) : null,
        triggered_by: last.by, error: null,
      },
    };
  });
});

route("POST", "/api/projects/:code/batches/:job/rerun", ({ params }) => {
  need(params.code, "manager");
  if (!projects[params.code].jobs.some((j) => j.job === params.job)) throw notFound();
  (state.batches[params.code] ??= []).push({ job: params.job, status: "queued", requested_at: Date.now(), by: ME.name });
  save();
  return { ok: true };
});


// ---------------------------------------------------------------- 관리자 (/api/admin)
function needAdmin() {
  if (state.persona !== "admin") throw new HttpError(403, "FORBIDDEN", "권한이 없습니다.");
}

function audit(action: string, target: Record<string, unknown>, detail: Record<string, unknown> | null = null) {
  state.audit.unshift({ id: state.nextId++, ts: iso(Date.now()), actor_emp_no: ME.emp_no, actor_name: ME.name,
    action, target, detail });
}

function targetUser(emp: string): UserState {
  const u = state.users.find((x) => x.emp_no === emp);
  if (!u) throw notFound();
  if (u.emp_no === ME.emp_no) {
    throw new HttpError(422, "VALIDATION_ERROR", "자기 자신의 관리자 권한·사용 여부는 바꿀 수 없습니다.");
  }
  return u;
}

route("GET", "/api/admin/users", (): AdminUser[] => {
  needAdmin();
  return state.users.map((u) => {
    const roles: Record<string, Role> = {};
    for (const [code, ms] of Object.entries(state.members)) {
      const m = ms.find((x) => x.emp_no === u.emp_no);
      if (m) roles[code] = m.role;
    }
    return { ...u, roles };
  }).sort((a, b) => a.name.localeCompare(b.name, "ko"));
});

route("PUT", "/api/admin/users/:emp/admin", ({ params, body }) => {
  needAdmin();
  const v = (body as { is_admin: boolean }).is_admin;
  targetUser(params.emp).is_admin = v;
  audit("admin_set", { emp_no: params.emp }, { is_admin: v });
  save();
  return { ok: true };
});

route("PUT", "/api/admin/users/:emp/active", ({ params, body }) => {
  needAdmin();
  const v = (body as { is_active: boolean }).is_active;
  targetUser(params.emp).is_active = v;
  audit("active_set", { emp_no: params.emp }, { is_active: v });
  save();
  return { ok: true };
});

route("POST", "/api/admin/users/:emp/logout", ({ params }) => {
  needAdmin();
  if (!state.users.some((x) => x.emp_no === params.emp)) throw notFound();
  audit("force_logout", { emp_no: params.emp });
  save();
  return { ok: true };
});

/** 미리보기용 배치 실행 기록: 실제 프로젝트 배치 + 예시 프로젝트의 일 배치(한 번 실패) */
function batchRuns(): AdminBatchRun[] {
  const now = Date.now();
  const runs: AdminBatchRun[] = [];
  let id = 1;
  for (const [code, list] of Object.entries(state.batches)) {
    for (const b of list) {
      runs.push({ id: id++, project: code, job: b.job, status: b.status === "queued" ? "success" : b.status,
        started_at: iso(b.requested_at), finished_at: iso(b.requested_at + 40_000), rows: 1200, data_as_of: iso(b.requested_at),
        error: null });
    }
  }
  for (let d = 0; d < 7; d++) {
    const at = now - (d * 24 + 4) * HOUR;
    const failed = d === 0; // 가장 최근 실행이 실패 → 운영 현황에 경고가 보인다
    runs.push({ id: id++, project: "spc_monitor", job: "daily_load", status: failed ? "failed" : "success",
      started_at: iso(at), finished_at: iso(at + 95_000), rows: failed ? null : 18_000 + d * 37, data_as_of: failed ? null : iso(at),
      error: failed ? "UPSTREAM_TIMEOUT: starrocks" : null });
  }
  return runs.sort((a, b) => b.started_at.localeCompare(a.started_at));
}

route("GET", "/api/admin/projects", (): AdminProject[] => {
  needAdmin();
  const runs = batchRuns();
  const all = [
    ...Object.entries(projects).map(([code, p]) => ({ code, name: p.meta.name, category: p.category, refresh_mode: p.meta.refresh_mode })),
    ...EXTRA_PROJECTS.map((p) => ({ code: p.code, name: p.name, category: p.category, refresh_mode: p.refresh_mode })),
  ];
  return all.map((p) => {
    const ms = state.members[p.code] ?? [];
    const last = runs.find((r) => r.project === p.code);
    return {
      ...p, is_active: true, members: ms.length, managers: ms.filter((m) => m.role === "manager").map((m) => m.name),
      pending_requests: (state.requests[p.code] ?? []).length,
      last_batch_status: last?.status ?? null, last_batch_at: last?.started_at ?? null,
    };
  });
});

route("GET", "/api/admin/batch-runs", ({ query }): AdminBatchRun[] => {
  needAdmin();
  const status = query.get("status");
  return batchRuns().filter((r) => !status || r.status === status).slice(0, Number(query.get("limit") ?? 100));
});

route("GET", "/api/admin/usage", ({ query }): AdminUsage[] => {
  needAdmin();
  const days = Number(query.get("days") ?? 30);
  const out: AdminUsage[] = [];
  const today = new Date();
  for (const code of Object.keys(projects)) {
    const r = rng(hash(`usage:${code}`));
    for (let d = 1; d <= days; d++) {
      const day = new Date(today.getTime() - d * 24 * HOUR);
      const weekend = day.getDay() === 0 || day.getDay() === 6;
      const users = weekend ? Math.floor(r() * 3) : 8 + Math.floor(r() * 14);
      out.push({
        day: day.toISOString().slice(0, 10), project: code, active_users: users, requests: users * (30 + Math.floor(r() * 40)),
        judgments: Math.floor(users * r() * 6), avg_ms: 180 + Math.floor(r() * 120), p95_ms: 600 + Math.floor(r() * 900),
        errors: r() < 0.15 ? 1 + Math.floor(r() * 4) : 0,
      });
    }
  }
  return out;
});

route("GET", "/api/admin/connectors", (): ConnectorHealth[] => {
  needAdmin();
  return [
    { source: "starrocks", ok: true },
    { source: "emp", ok: true },
    { source: "metro_api", ok: false, reason: "ReadTimeout" },
  ];
});

route("GET", "/api/admin/audit-logs", ({ query }): AuditLogRow[] => {
  needAdmin();
  const action = query.get("action");
  const emp = query.get("emp_no")?.trim();
  return state.audit
    .filter((a) => (!action || a.action === action) && (!emp || a.actor_emp_no === emp))
    .slice(0, Number(query.get("limit") ?? 200));
});

// ---------------------------------------------------------------- 공지사항·VOC (app/core/board.py)
function noticeOut(n: State["notices"][number]): Notice {
  const { active, ...rest } = n;
  void active;
  return rest;
}

route("GET", "/api/notices", (): Notice[] =>
  state.notices.filter((n) => n.active)
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.created_at.localeCompare(a.created_at))
    .map(noticeOut));

function checkText(b: { title?: string; body?: string }) {
  if (!b.title?.trim() || !b.body?.trim()) throw new HttpError(422, "VALIDATION_ERROR", "제목과 내용을 입력해 주세요.");
}

route("POST", "/api/admin/notices", ({ body }) => {
  needAdmin();
  const b = body as NoticeIn;
  checkText(b);
  const n = { id: state.nextId++, title: b.title.trim(), body: b.body.trim(), pinned: !!b.pinned, author_name: ME.name,
    created_at: iso(Date.now()), updated_at: null, active: true };
  state.notices.unshift(n);
  audit("notice_create", { notice_id: n.id }, { title: n.title });
  save();
  return noticeOut(n);
});

route("PUT", "/api/admin/notices/:id", ({ params, body }) => {
  needAdmin();
  const n = state.notices.find((x) => x.id === Number(params.id) && x.active);
  if (!n) throw notFound();
  const b = body as NoticeIn;
  checkText(b);
  Object.assign(n, { title: b.title.trim(), body: b.body.trim(), pinned: !!b.pinned, updated_at: iso(Date.now()) });
  audit("notice_update", { notice_id: n.id }, { title: n.title });
  save();
  return { ok: true };
});

route("DELETE", "/api/admin/notices/:id", ({ params }) => {
  needAdmin();
  const n = state.notices.find((x) => x.id === Number(params.id) && x.active);
  if (!n) throw notFound();
  n.active = false;
  audit("notice_delete", { notice_id: n.id }, { title: n.title });
  save();
  return { ok: true };
});

/** 권한 있는 프로젝트의 VOC (관리자는 전부). project=a,b로 메뉴 묶음만. */
route("GET", "/api/vocs", ({ query }): Voc[] => {
  const pick = (query.get("project") ?? "").split(",").filter(Boolean);
  const status = query.get("status");
  return state.vocs.filter((v) => roleIn(v.project) && (!pick.length || pick.includes(v.project)) && (!status || v.status === status));
});

route("POST", "/api/projects/:code/vocs", ({ params, body }) => {
  need(params.code, "viewer");
  const b = body as VocIn;
  checkText(b);
  state.vocs.unshift({ id: state.nextId++, project: params.code, category: b.category, title: b.title.trim(),
    body: b.body.trim(), status: "open", author_name: ME.name, author_emp_no: ME.emp_no, created_at: iso(Date.now()),
    reply: null, replied_by_name: null, replied_at: null });
  save();
  return { ok: true };
});

route("PUT", "/api/projects/:code/vocs/:id", ({ params, body }) => {
  need(params.code, "manager");
  const v = state.vocs.find((x) => x.id === Number(params.id) && x.project === params.code);
  if (!v) throw notFound();
  const b = body as VocUpdateIn;
  const reply = b.reply?.trim() || null;
  if (reply !== v.reply) Object.assign(v, { reply, replied_by_name: ME.name, replied_at: iso(Date.now()) });
  v.status = b.status;
  audit("voc_update", { project: params.code, voc_id: v.id }, { status: b.status });
  save();
  return { ok: true };
});

route("GET", "/api/preferences/:scope/:key", ({ params }) => ({ value: state.prefs[`${params.scope}/${params.key}`] ?? null }));
route("PUT", "/api/preferences/:scope/:key", ({ params, body }) => {
  state.prefs[`${params.scope}/${params.key}`] = (body as { value: unknown }).value;
  save();
  return { ok: true };
});
route("POST", "/api/client-errors", () => ({ ok: true }));
route("POST", "/auth/local-login", () => ({ ok: true }));
route("POST", "/auth/logout", () => ({ ok: true }));

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "x-mock": MOCK_MARKER } });

/** fetch와 같은 모양으로 응답한다. 실제 네트워크처럼 약간 늦게 답한다. */
export async function mockFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const [pathname, search = ""] = input.split("?", 2);
  const url = { pathname, searchParams: new URLSearchParams(search) };
  const method = (init.method ?? "GET").toUpperCase();
  const body = typeof init.body === "string" && init.body ? JSON.parse(init.body) : undefined;
  if (import.meta.env.MODE !== "test") await new Promise((r) => setTimeout(r, 120 + Math.random() * 230));
  for (const [m, re, h] of routes) {
    const match = m === method ? re.exec(url.pathname) : null;
    if (!match) continue;
    try {
      const out = await h({ params: { ...match.groups }, query: url.searchParams, body });
      return out instanceof Response ? out : json(200, out);
    } catch (e) {
      if (e instanceof HttpError) {
        return json(e.status, { code: e.code, message: e.message, request_id: "mock", detail: e.detail });
      }
      throw e;
    }
  }
  return json(404, { code: "NOT_FOUND", message: "요청한 항목을 찾을 수 없습니다.", request_id: "mock", detail: {} });
}
