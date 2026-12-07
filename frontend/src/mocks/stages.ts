// 미리보기 서버의 판정 단계(meta.stages) 처리. 백엔드 core(app/core/project.py Stage)와 같은 규칙:
// - 단계 판정 키 = 기본 키 + key_extra (예: PUB_NO=PUB-00001|STAGE=YIELD)
// - 목록 행마다 stage_judgments(단계별 판정)를 붙이고, 프로젝트의 finalize_rows로 계산 컬럼을 채운다
// 프로젝트별 finalize는 백엔드 service.finalize_rows를 옮긴 것이다 (변경점: yield_stage.py).
import type { JudgmentState, ProjectMeta } from "@/lib/types";

export const DEFAULT_STAGE = "main";

/** app/core/target_key.make_target_key와 같은 규칙: 키 대문자·알파벳순, 값 앞뒤 공백 제거 후 대문자 */
export function makeKey(row: Record<string, unknown>, fields: string[], extra: Record<string, string> = {}): string {
  const norm = (v: unknown) => String(typeof v === "number" && Number.isInteger(v) ? v : v ?? "").trim().toUpperCase();
  const parts = [...fields.map((f) => [f.toUpperCase(), norm(row[f])]), ...Object.entries(extra).map(([k, v]) => [k.toUpperCase(), norm(v)])];
  return parts.sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join("|");
}

export function stageKey(meta: ProjectMeta, row: Record<string, unknown>, stage: string): string {
  const st = meta.stages?.find((s) => s.code === stage);
  return makeKey(row, meta.target_key_fields, st?.key_extra ?? {});
}

/** 판정 키 → 단계 코드 (key_extra가 모두 들어 있는 단계, 없으면 기본 단계) */
export function stageOfKey(meta: ProjectMeta, key: string): string {
  const attrs = Object.fromEntries(key.split("|").map((kv) => {
    const [k, v] = kv.split("=", 2);
    return [k.toLowerCase(), v];
  }));
  const st = meta.stages?.find((s) => Object.entries(s.key_extra).every(([k, v]) => attrs[k.toLowerCase()] === v.trim().toUpperCase()));
  return st?.code ?? DEFAULT_STAGE;
}

/** 그 단계의 컬럼·필터·범례로 바꾼 meta (엑셀 내보내기 허용 컬럼 등) */
export function stageView(meta: ProjectMeta, stage: string): ProjectMeta {
  const st = meta.stages?.find((s) => s.code === stage);
  return st ? { ...meta, columns: st.columns, filters: st.filters, color_by: st.color_by, default_color_by: st.default_color_by } : meta;
}

type Row = Record<string, unknown>;
type Finalize = (rows: Row[], stage: string, labels: Record<string, string>, today: string) => void;

// ---------------------------------------------------------------- 변경점: backend/app/projects/change_point/yield_stage.py
function changePointFinal(first: string | null, yld: string | null): string {
  if (first === "NG" || yld === "NG") return "이상 있음";
  if (first === "HOLD" || yld === "HOLD") return "재확인";
  if (!first) return "Inline 대기";
  if (!yld) return "수율 대기";
  return "이상 없음";
}

const changePoint: Finalize = (rows, stage, labels, today) => {
  for (const r of rows) {
    const sj = (r.stage_judgments ?? {}) as Record<string, JudgmentState | null>;
    const first = sj.main?.result_code ?? null;
    const yld = sj.yield?.result_code ?? null;
    r.final_status = changePointFinal(first, yld);
    if (stage === "yield") {
      r.first_status = first ? labels[first] ?? first : "미판정";
    } else {
      const due = r.yield_due ? String(r.yield_due).slice(0, 10) : null;
      const days = due ? Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000) : 0;
      // yield_ready·yield_rate는 백엔드가 수집률 조건(config.YIELD_MIN_COLLECTION)까지 보고 채운 값
      const rate = typeof r.yield_rate === "number" ? r.yield_rate : null;
      r.yield_status = yld ? labels[yld] ?? yld : !due ? "예정일 없음" : days > 0 ? `대기 · ${due.slice(5)} (D-${days})`
        : r.yield_ready === false ? (rate !== null ? `수집 중 · ${Math.round(rate * 100)}%` : "수집 중") : "판정 가능";
    }
  }
};

export const FINALIZE: Record<string, Finalize> = { change_point: changePoint };
