// UI 미리보기 전용: 판정 대상 엑셀 내보내기. 백엔드 app/core/export.py를 그대로 옮긴 축약판.
// 실제 규칙은 백엔드 쪽이 기준이고 tests/test_export.py가 검사한다. 이 파일은 미리보기에서 파일 모양을 보는 용도다.
import type { ColumnSpec, ItemRow, JudgmentLogRow, ProjectMeta } from "@/lib/types";
import { buildXlsx, type XCell } from "@/mocks/xlsx";

export const MAX_ROWS = 10_000;
const JUDGMENT_COLUMNS: Record<string, string> = { _judgment: "판정", _judged_by: "판정자" };
const FORMULA_START = ["=", "+", "-", "@", "\t", "\r", "\n"];

/** 서버의 VALIDATION_ERROR(422)에 해당. server.ts가 HTTP 오류로 바꾼다. */
export class ExportError extends Error {}

export const safeText = (v: string) => (FORMULA_START.some((c) => v.startsWith(c)) ? `'${v}` : v);

/** UTC ISO → "YYYY-MM-DD HH:mm" (KST). 시간대 없는 값은 UTC로 본다. */
export function kst(v: unknown): string | null {
  if (v == null || v === "") return null;
  const s = String(v);
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) || s.length <= 10 ? s : `${s}Z`);
  if (Number.isNaN(d.getTime())) return safeText(s);
  const k = new Date(d.getTime() + 9 * 3600_000);
  return k.toISOString().slice(0, 16).replace("T", " ");
}

function cell(r: ItemRow, col: string): unknown {
  if (col === "_judgment") return r.judgment?.result_code ?? "";
  if (col === "_judged_by") return r.judgment?.judged_by_name ?? "";
  return r[col];
}

const natural = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true, sensitivity: "base" });

export function exportItems(meta: ProjectMeta, all: ItemRow[], query: URLSearchParams, user: { name: string; emp_no: string }) {
  const allowed: Record<string, string> = {
    ...Object.fromEntries(meta.columns.filter((c) => c.exportable !== false).map((c) => [c.name, c.label])),
    ...JUDGMENT_COLUMNS,
  };
  const rc = Object.fromEntries(meta.result_codes.map((c) => [c.code, c.label]));
  const status = query.get("status") || "unjudged";
  if (!["all", "unjudged", ...Object.keys(rc)].includes(status)) throw new ExportError("판정 상태 값을 확인해 주세요.");
  const rawSort = query.get("sort") || "";
  const desc = rawSort.startsWith("-");
  const sort = rawSort.replace(/^-+/, "");
  if (sort && !(sort in allowed)) throw new ExportError("정렬할 수 없는 컬럼입니다.");
  const reqCols = (query.get("columns") ?? "").split(",").filter(Boolean);
  if (reqCols.some((c) => !(c in allowed))) throw new ExportError("내보낼 수 없는 컬럼이 있습니다.");
  const columns = reqCols.length ? [...new Set(reqCols)] : Object.keys(allowed);
  const narrow = meta.filters.filter((f) => !f.server && f.kind === "multi_select" && query.get(f.name))
    .map((f) => [f.name, query.get(f.name)!.split(",").filter(Boolean)] as const);
  const q = (query.get("q") ?? "").trim().toLowerCase();

  let rows = all.filter((r) => {
    if (status === "unjudged" && r.judgment) return false;
    if (status !== "all" && status !== "unjudged" && r.judgment?.result_code !== status) return false;
    if (narrow.some(([n, sel]) => !sel.includes(String(r[n] ?? "")))) return false;
    if (q && !Object.values(r).some((v) => typeof v !== "object" && String(v ?? "").toLowerCase().includes(q))) return false;
    return true;
  });
  if (sort) {
    const filled = rows.filter((r) => cell(r, sort) != null && cell(r, sort) !== "");
    const empty = rows.filter((r) => cell(r, sort) == null || cell(r, sort) === "");
    const numeric = filled.every((r) => typeof cell(r, sort) === "number");
    filled.sort((a, b) => {
      const x = cell(a, sort), y = cell(b, sort);
      const c = numeric ? (x as number) - (y as number) : natural(String(x), String(y));
      return desc ? -c : c;
    });
    rows = [...filled, ...empty];
  }
  if (rows.length > MAX_ROWS) {
    throw new ExportError(`한 번에 ${MAX_ROWS.toLocaleString()}행까지 내려받을 수 있습니다 (지금 ${rows.length.toLocaleString()}행). 조건을 좁혀 주세요.`);
  }

  const spec = (c: string): ColumnSpec | undefined => meta.columns.find((x) => x.name === c);
  const header = columns.map((c) => allowed[c] + (spec(c)?.kind === "date" ? " (KST)" : ""));
  const body: XCell[][] = rows.map((r) => columns.map((c) => {
    const v = cell(r, c);
    const s = spec(c);
    if (c === "_judgment") return v ? rc[String(v)] ?? String(v) : null;
    if (s?.kind === "number" && typeof v === "number") return s.digits != null ? Number(v.toFixed(s.digits)) : v;
    if (s?.kind === "date") return kst(v);
    return v == null || v === "" ? null : safeText(String(v));
  }));
  const widths = header.map((h, i) => Math.min(60, Math.max(8, Math.round(
    Math.max(h.length, ...body.map((r) => String(r[i] ?? "").length)) * 1.2) + 2)));

  const now = new Date();
  const stamp = new Date(now.getTime() + 9 * 3600_000).toISOString();
  const fl = Object.fromEntries(meta.filters.map((f) => [f.name, f.label]));
  const statusLabel: Record<string, string> = { all: "전체", unjudged: "미판정", ...rc };
  const cond: [string, string][] = [
    ["프로젝트", `${meta.name} (${meta.code})`], ["화면", "판정 대상"],
    ...(query.get("from") || query.get("to") ? [["기간", `${query.get("from") ?? ""} ~ ${query.get("to") ?? ""}`] as [string, string]] : []),
    ["판정 상태", statusLabel[status] ?? status],
    ...narrow.map(([n, sel]): [string, string] => [fl[n] ?? n, sel.join(", ")]),
    ...(q ? [["검색어", query.get("q")!.trim()] as [string, string]] : []),
    ...(sort ? [["정렬", `${allowed[sort]} ${desc ? "내림차순" : "오름차순"}`] as [string, string]] : []),
    ["행 수", String(rows.length)], ["내려받은 사람", `${user.name} (${user.emp_no})`],
    ["내려받은 시각 (KST)", stamp.slice(0, 16).replace("T", " ")],
  ];
  const blob = buildXlsx([
    { name: "목록", rows: [header, ...body], widths },
    { name: "조건", rows: cond.map(([k, v]) => [k, safeText(v)]), widths: [22, 60] },
  ]);
  const safeName = meta.name.replace(/[\\/:*?"<>|\s]+/g, "_").replace(/^_+|_+$/g, "") || "export";
  const name = `${safeName}_판정대상_${stamp.slice(0, 10).replace(/-/g, "")}_${stamp.slice(11, 16).replace(":", "")}.xlsx`;
  return { blob, name, rows: rows.length };
}

const ACTION_LABEL: Record<string, string> = { create: "신규", update: "수정", revoke: "취소" };

/** 판정 이력 엑셀 (백엔드 export.build_history_workbook의 축약판) */
export function exportHistory(meta: ProjectMeta, rows: JudgmentLogRow[], query: URLSearchParams, user: { name: string; emp_no: string }) {
  if (rows.length > MAX_ROWS) {
    throw new ExportError(`한 번에 ${MAX_ROWS.toLocaleString()}행까지 내려받을 수 있습니다 (지금 ${rows.length.toLocaleString()}행). 조건을 좁혀 주세요.`);
  }
  const rc = Object.fromEntries(meta.result_codes.map((c) => [c.code, c.label]));
  const stages: Record<string, string> | null = meta.stages?.length
    ? { main: meta.default_stage_label ?? "기본", ...Object.fromEntries(meta.stages.map((s) => [s.code, s.label])) } : null;
  const label = (f: string) => meta.columns.find((c) => c.name === f)?.label ?? f;
  const header = ["판정일시 (KST)", ...(stages ? ["단계"] : []), ...meta.target_key_fields.map(label), "구분", "결과", "판정자", "코멘트", "버전"];
  const text = (v: unknown) => (v == null || v === "" ? null : safeText(String(v)));
  const body: XCell[][] = rows.map((r) => [
    kst(r.judged_at), ...(stages ? [stages[r.stage] ?? r.stage] : []),
    ...meta.target_key_fields.map((f) => text(r.attrs[f])),
    ACTION_LABEL[r.action] ?? r.action, r.action === "revoke" ? null : text(rc[r.result_code ?? ""] ?? r.result_code),
    text(r.judged_by_name), text(r.comment), r.version,
  ]);
  const widths = header.map((h, i) => Math.min(60, Math.max(8, Math.round(
    Math.max(h.length, ...body.map((r) => String(r[i] ?? "").length)) * 1.2) + 2)));
  const now = new Date();
  const stamp = new Date(now.getTime() + 9 * 3600_000).toISOString();
  const get = (k: string) => query.get(k)?.trim() || "";
  const cond: [string, string][] = [
    ["프로젝트", `${meta.name} (${meta.code})`], ["화면", "판정 이력"],
    ...(get("from") || get("to") ? [["판정일 (KST)", `${get("from")} ~ ${get("to")} (끝 날짜 제외)`] as [string, string]] : []),
    ...(get("stage") ? [["단계", stages?.[get("stage")] ?? get("stage")] as [string, string]] : []),
    ...(get("result_code") ? [["결과", rc[get("result_code")] ?? get("result_code")] as [string, string]] : []),
    ...(get("judged_by") ? [["판정자", get("judged_by")] as [string, string]] : []),
    ...(get("q") ? [["대상", get("q")] as [string, string]] : []),
    ["행 수", String(rows.length)], ["내려받은 사람", `${user.name} (${user.emp_no})`],
    ["내려받은 시각 (KST)", stamp.slice(0, 16).replace("T", " ")],
  ];
  const blob = buildXlsx([
    { name: "목록", rows: [header, ...body], widths },
    { name: "조건", rows: cond.map(([k, v]) => [k, safeText(v)]), widths: [22, 60] },
  ]);
  const safeName = meta.name.replace(/[\\/:*?"<>|\s]+/g, "_").replace(/^_+|_+$/g, "") || "export";
  const name = `${safeName}_판정이력_${stamp.slice(0, 10).replace(/-/g, "")}_${stamp.slice(11, 16).replace(":", "")}.xlsx`;
  return { blob, name, rows: rows.length };
}
