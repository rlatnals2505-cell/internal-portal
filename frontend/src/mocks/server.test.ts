// UI 미리보기 가짜 API가 실제 API와 같은 규칙(권한, 버전 충돌, 응답 모양)으로 동작하는지 확인한다.
import { beforeEach, describe, expect, it } from "vitest";
import { mockFetch, resetMock, setPersona } from "@/mocks/server";
import { defaultPeriod } from "@/lib/urlState";
import { dispositionFileName } from "@/lib/api";
import { kst, safeText } from "@/mocks/exportItems";
import type { AdminUser, AuditLogRow, Dashboard, Member, Notice, ProjectSummary, Voc, ItemDetail, ItemsResponse, JudgmentLogRow, JudgmentState, Me } from "@/lib/types";

const CODE = "change_point";

async function call<T>(path: string, method = "GET", body?: unknown): Promise<{ status: number; body: T }> {
  const res = await mockFetch(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as T };
}

describe("mock API", () => {
  beforeEach(() => resetMock());

  it("관리 API: 관리자만 호출, 자기 자신은 바꿀 수 없고, 변경은 감사 로그에 남는다", async () => {
    expect((await call("/api/admin/users")).status).toBe(403); // 기본(담당자)은 관리자가 아니다
    setPersona("admin");
    const me = await call<Me>("/api/me");
    expect(me.body.is_admin).toBe(true);
    expect(me.body.roles[CODE]).toBe("manager");
    const users = await call<AdminUser[]>("/api/admin/users");
    const other = users.body.find((u) => u.emp_no !== me.body.emp_no && !u.is_admin)!;
    expect((await call(`/api/admin/users/${me.body.emp_no}/admin`, "PUT", { is_admin: false })).status).toBe(422);
    expect((await call(`/api/admin/users/${other.emp_no}/admin`, "PUT", { is_admin: true })).status).toBe(200);
    const after = await call<AdminUser[]>("/api/admin/users");
    expect(after.body.find((u) => u.emp_no === other.emp_no)?.is_admin).toBe(true);
    const log = await call<AuditLogRow[]>("/api/admin/audit-logs?action=admin_set");
    expect(log.body[0].target).toEqual({ emp_no: other.emp_no });
  });

  it("대시보드형 프로젝트: 대시보드만 있고 판정 API·판정 역할·미판정 수가 없다", async () => {
    const dash = "idx_f";
    const d = await call<Dashboard>(`/api/projects/${dash}/dashboard`);
    expect(d.status).toBe(200);
    expect(d.body.kpis.length).toBeGreaterThan(0);
    for (const c of d.body.charts) expect(d.body.datasets[c.data_ref ?? ""]).toBeDefined();
    expect((await call(`/api/projects/${dash}/items`)).status).toBe(404);
    expect((await call(`/api/projects/${CODE}/dashboard`)).status).toBe(404);
    const list = await call<ProjectSummary[]>("/api/projects");
    const p = list.body.find((x) => x.code === dash)!;
    expect(p.kind).toBe("dashboard");
    expect(p.unjudged).toBeNull();
    const members = await call<Member[]>(`/api/projects/${dash}/members`);
    expect(members.body.some((m) => m.role === "judge")).toBe(false);
  });

  it("공지: 누구나 보고 관리자만 쓴다, 고정 공지가 먼저", async () => {
    const before = await call<Notice[]>("/api/notices");
    expect(before.body[0].pinned).toBe(true);
    const body = { title: "새 공지", body: "내용", pinned: false };
    expect((await call("/api/admin/notices", "POST", body)).status).toBe(403);
    setPersona("admin");
    expect((await call("/api/admin/notices", "POST", body)).status).toBe(200);
    const after = await call<Notice[]>("/api/notices");
    expect(after.body.length).toBe(before.body.length + 1);
    expect(after.body[0].pinned).toBe(true); // 새 공지라도 고정 공지 아래
  });

  it("VOC: 메뉴 멤버가 올리고, 답변은 담당자만. 목록은 권한 있는 프로젝트만", async () => {
    setPersona("none");
    expect((await call<Voc[]>("/api/vocs")).body).toEqual([]);
    expect((await call(`/api/projects/${CODE}/vocs`, "POST", { category: "bug", title: "x", body: "y" })).status).toBe(403);
    setPersona("viewer");
    const ok = await call(`/api/projects/${CODE}/vocs`, "POST", { category: "bug", title: "오류", body: "내용" });
    expect(ok.status).toBe(200);
    const list = await call<Voc[]>(`/api/vocs?project=${CODE}`);
    expect(list.body.every((v) => v.project === CODE)).toBe(true);
    const mine = list.body[0];
    expect([mine.title, mine.status, mine.project]).toEqual(["오류", "open", CODE]);
    const upd = { status: "done", reply: "고쳤습니다" };
    setPersona("judge");
    expect((await call(`/api/projects/${CODE}/vocs/${mine.id}`, "PUT", upd)).status).toBe(403);
    setPersona("manager");
    expect((await call(`/api/projects/${CODE}/vocs/${mine.id}`, "PUT", upd)).status).toBe(200);
    const after = await call<Voc[]>("/api/vocs");
    expect(after.body.find((v) => v.id === mine.id)).toMatchObject({ status: "done", reply: "고쳤습니다" });
  });

  it("VOC 예시는 메뉴마다 반복되지 않고, 묶음 필터는 그 메뉴들만 돌려준다", async () => {
    const all = (await call<Voc[]>("/api/vocs")).body;
    expect(new Set(all.map((v) => v.title)).size).toBe(all.length);
    const group = (await call<Voc[]>("/api/vocs?project=auto_beta,auto_gamma")).body;
    expect(group.length).toBeGreaterThan(0);
    expect(group.every((v) => ["auto_beta", "auto_gamma"].includes(v.project))).toBe(true);
  });

  it("기본 역할은 담당자", async () => {
    const me = await call<Me>("/api/me");
    expect(me.body.roles[CODE]).toBe("manager");
  });

  it("목록 날짜가 오늘 기준으로 옮겨져 기본 기간 안에 모두 들어온다", async () => {
    const all = await call<ItemsResponse>(`/api/projects/${CODE}/items`);
    const { from, to } = defaultPeriod(60);
    const inPeriod = await call<ItemsResponse>(`/api/projects/${CODE}/items?from=${from}&to=${to}`);
    expect(all.body.rows.length).toBeGreaterThan(0);
    expect(inPeriod.body.rows.length).toBe(all.body.rows.length);
    const s = inPeriod.body.summary;
    expect(s.unjudged + Object.values(s.by_code).reduce((a, b) => a + b, 0)).toBe(s.total);
  });

  it("판정 저장: 버전이 맞으면 저장, 다르면 409 + 최신 판정", async () => {
    const items = await call<ItemsResponse>(`/api/projects/${CODE}/items`);
    const row = items.body.rows.find((r) => !r.judgment)!;
    const ok = await call<JudgmentState>(`/api/projects/${CODE}/judgments`, "POST",
      { key: row.target_key, result_code: "HOLD", comment: "확인 필요", expected_version: 0 });
    expect(ok.status).toBe(200);
    expect(ok.body.version).toBe(1);

    const stale = await call<{ code: string; detail: { latest: JudgmentState } }>(`/api/projects/${CODE}/judgments`, "POST",
      { key: row.target_key, result_code: "OK", expected_version: 0 });
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe("JUDGMENT_CONFLICT");
    expect(stale.body.detail.latest.result_code).toBe("HOLD");

    const detail = await call<ItemDetail>(`/api/projects/${CODE}/items/detail?key=${encodeURIComponent(row.target_key)}`);
    expect(detail.body.version).toBe(1);
    expect(detail.body.target_key).toBe(row.target_key);
    expect(detail.body.charts.length).toBeGreaterThan(0);
  });

  it("조회자는 판정할 수 없고, 권한 없음이면 프로젝트를 열 수 없다", async () => {
    setPersona("viewer");
    const items = await call<ItemsResponse>(`/api/projects/${CODE}/items`);
    const denied = await call<{ code: string }>(`/api/projects/${CODE}/judgments`, "POST",
      { key: items.body.rows[0].target_key, result_code: "OK", expected_version: 0 });
    expect(denied.status).toBe(403);
    expect(denied.body.code).toBe("FORBIDDEN");

    setPersona("none");
    expect((await call(`/api/projects/${CODE}/meta`)).status).toBe(403);
    expect((await call(`/api/projects/${CODE}/members`)).status).toBe(403);
  });

  it("판정 이력 목록: 결과 필터, 최신순", async () => {
    const log = await call<JudgmentLogRow[]>(`/api/projects/${CODE}/judgments?result_code=OK`);
    expect(log.body.length).toBeGreaterThan(0);
    expect(log.body.every((r) => r.result_code === "OK")).toBe(true);
    const times = log.body.map((r) => r.judged_at);
    expect([...times].sort().reverse()).toEqual(times);
  });

  it("권한 요청을 승인하면 멤버가 된다", async () => {
    const reqs = await call<{ id: number; emp_no: string }[]>(`/api/projects/${CODE}/access-requests?status=pending`);
    const req = reqs.body[0];
    await call(`/api/projects/${CODE}/access-requests/${req.id}/decide`, "POST", { decision: "approved" });
    const members = await call<{ emp_no: string }[]>(`/api/projects/${CODE}/members`);
    expect(members.body.some((m) => m.emp_no === req.emp_no)).toBe(true);
    const after = await call<unknown[]>(`/api/projects/${CODE}/access-requests?status=pending`);
    expect(after.body.length).toBe(reqs.body.length - 1);
  });

  it("판정 단계: 수율 목록·팝업은 STAGE 키를 쓰고, 두 단계 판정이 섞이지 않으며 최종 상태로 합쳐진다", async () => {
    const yp = defaultPeriod(120);
    const y = await call<ItemsResponse>(`/api/projects/${CODE}/items?from=${yp.from}&to=${yp.to}&stage=yield`);
    expect(y.status).toBe(200);
    expect(y.body.rows.length).toBeGreaterThan(0);
    const yr = y.body.rows[0];
    expect(yr.target_key).toMatch(/\|STAGE=YIELD$/);
    const mainKey = yr.target_key.replace("|STAGE=YIELD", "");
    expect(yr.final_status).toBe("Inline 대기");

    const d = await call<ItemDetail>(`/api/projects/${CODE}/items/detail?key=${encodeURIComponent(yr.target_key)}`);
    expect(d.status).toBe(200);
    expect(d.body.target_key).toBe(yr.target_key);
    expect(new Set(d.body.charts.map((c) => c.group))).toEqual(new Set(["수율", "불량 Bin 비율"]));

    // Inline OK → 수율 대기, 수율 NG → 최종 이상 있음. 수율 판정이 Inline 판정을 덮어쓰지 않는다
    expect((await call(`/api/projects/${CODE}/judgments`, "POST", { key: mainKey, result_code: "OK", expected_version: 0 })).status).toBe(200);
    const after1 = await call<ItemsResponse>(`/api/projects/${CODE}/items?from=${yp.from}&to=${yp.to}&stage=yield`);
    const r1 = after1.body.rows.find((r) => r.target_key === yr.target_key)!;
    expect(r1.judgment).toBeNull();
    expect([r1.final_status, r1.first_status]).toEqual(["수율 대기", "이상 없음"]);
    expect((await call(`/api/projects/${CODE}/judgments`, "POST", { key: yr.target_key, result_code: "NG", expected_version: 0 })).status).toBe(200);
    const mp = defaultPeriod(120);
    const main = await call<ItemsResponse>(`/api/projects/${CODE}/items?from=${mp.from}&to=${mp.to}`);
    const m = main.body.rows.find((r) => r.target_key === mainKey)!;
    expect(m.judgment?.result_code).toBe("OK");
    expect([m.final_status, m.yield_status]).toEqual(["이상 있음", "이상 있음"]);
    // 수율 예정일 전인 건은 '대기 · MM-DD (D-n)'
    expect(main.body.rows.some((r) => String(r.yield_status).startsWith("대기 · "))).toBe(true);
    expect((await call(`/api/projects/${CODE}/items?stage=nope`)).status).toBe(404);

    // 판정 이력: 단계 표시·단계 필터, 이력 엑셀
    const all = await call<JudgmentLogRow[]>(`/api/projects/${CODE}/judgments`);
    expect(all.body.slice(0, 2).map((r) => [r.target_key, r.stage])).toEqual([[yr.target_key, "yield"], [mainKey, "main"]]);
    const onlyYield = await call<JudgmentLogRow[]>(`/api/projects/${CODE}/judgments?stage=yield`);
    expect(onlyYield.body.every((r) => r.stage === "yield")).toBe(true);
    const onlyMain = await call<JudgmentLogRow[]>(`/api/projects/${CODE}/judgments?stage=main`);
    expect(onlyMain.body.some((r) => r.target_key === mainKey) && onlyMain.body.every((r) => r.stage === "main")).toBe(true);
    expect((await call(`/api/projects/${CODE}/judgments?stage=nope`)).status).toBe(422);
    const x = await mockFetch(`/api/projects/${CODE}/history/export?stage=yield`);
    expect(x.status).toBe(200);
    expect(dispositionFileName(x.headers.get("Content-Disposition"), "x")).toMatch(/^변경점_관리_판정이력_\d{8}_\d{4}\.xlsx$/);
    const xt = new TextDecoder().decode(await x.arrayBuffer());
    expect(xt).toContain("수율 판정");
    expect(xt).toContain(String(yr.pub_no));
  });

  it("변경점: 팝업의 변경 시점 세로선이 그 행의 변경 날짜에 놓인다 (표본을 돌려 써도)", async () => {
    const items = await call<ItemsResponse>("/api/projects/change_point/items");
    for (const row of items.body.rows.slice(0, 12)) {
      const d = await call<ItemDetail>(`/api/projects/change_point/items/detail?key=${encodeURIComponent(row.target_key)}`);
      const shapes = (d.body.charts[0].figure?.layout as { shapes: { x0: string }[] }).shapes;
      expect(Date.parse(shapes[0].x0)).toBe(Date.parse(String(row.change_date)));
      expect(d.body.charts[0].group).toBe(`Response · ${String(row.affected_process)} 계측`);
    }
  });

  it("엑셀 내보내기: 화면 조건대로 .xlsx, 한글 파일 이름, 허용 목록 밖은 422, 감사 기록 1건", async () => {
    const { from, to } = defaultPeriod(60);
    const list = await call<ItemsResponse>(`/api/projects/${CODE}/items?from=${from}&to=${to}`);
    const unjudged = list.body.rows.filter((r) => !r.judgment);
    const res = await mockFetch(`/api/projects/${CODE}/items/export?from=${from}&to=${to}&status=unjudged&sort=-pub_no`);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("spreadsheetml");
    const name = dispositionFileName(res.headers.get("Content-Disposition"), "x");
    expect(name).toMatch(/^변경점_관리_판정대상_\d{8}_\d{4}\.xlsx$/);
    // 압축 없는 zip이라 시트 XML을 글자로 읽을 수 있다
    const text = new TextDecoder().decode(await res.arrayBuffer());
    expect(text.startsWith("PK")).toBe(true);
    const keys = [...text.matchAll(/<row r="(\d+)"><c r="A\d+" t="inlineStr"><is><t xml:space="preserve">([^<]*)</g)].map((m) => m[2]);
    const expected = unjudged.map((r) => String(r.pub_no)).sort((a, b) => b.localeCompare(a, "en", { numeric: true }));
    expect(keys.slice(0, expected.length)).toEqual(expected); // 머리글(굵게, 정규식에서 빠짐) 다음부터 화면 정렬(-pub_no)과 같은 순서
    expect(text).toContain("내려받은 사람");

    expect((await call(`/api/projects/${CODE}/items/export?sort=nope`)).status).toBe(422);
    expect((await call(`/api/projects/${CODE}/items/export?columns=pub_no,x`)).status).toBe(422);
    setPersona("admin");
    const log = await call<AuditLogRow[]>("/api/admin/audit-logs?action=export_items");
    expect(log.body).toHaveLength(1);
    expect(log.body[0].target).toEqual({ project: CODE });
    expect(log.body[0].detail?.rows).toBe(unjudged.length);
  });

  it("엑셀 수식 주입 방지·KST", () => {
    expect(["=1+1", "+1", "-2", "@SUM(A1)", "	x"].map(safeText)).toEqual(["'=1+1", "'+1", "'-2", "'@SUM(A1)", "'	x"]);
    expect(safeText("1-2")).toBe("1-2");
    expect(kst("2026-12-01T15:30:00.000Z")).toBe("2026-12-02 00:30");
    expect(kst("2026-12-01T15:30:00")).toBe("2026-12-02 00:30"); // 시간대 없으면 UTC
    expect(dispositionFileName(`attachment; filename="a.xlsx"; filename*=UTF-8''${encodeURIComponent("한글 이름.xlsx")}`, "x"))
      .toBe("한글 이름.xlsx");
    expect(dispositionFileName('attachment; filename="a.xlsx"', "x")).toBe("a.xlsx");
    expect(dispositionFileName(null, "x")).toBe("x");
  });

  it("없는 경로는 404 JSON", async () => {
    const r = await call<{ code: string }>("/api/nope");
    expect(r.status).toBe(404);
    expect(r.body.code).toBe("NOT_FOUND");
  });
});
