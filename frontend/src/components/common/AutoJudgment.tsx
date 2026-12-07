// 판정 팝업의 자동판정 표시 (ItemDetail.auto_judgment가 있는 프로젝트만).
// 자동판정은 최종판정을 돕는 참고값이라 판정 색(result_codes)을 쓰지 않고 테마 상태색만 쓴다.
// - AutoSummary: 오른쪽 판정 패널 위 요약 + Fail 파라미터 목록 (누르면 그 줄로 스크롤)
// - AutoRowBar: 그래프 줄 위 배지. 누르면 검사별 값 표를 펼친다
// - OnlyFailToggle / OnlyFailEmpty: '자동판정 Fail만 보기'
import { useState } from "react";
import { ChevronDown, ListFilter } from "lucide-react";
import clsx from "clsx";
import type { AutoCheck, AutoJudgment, AutoJudgmentRow, AutoResult } from "@/lib/types";

const LABEL: Record<AutoResult, string> = { PASS: "Pass", FAIL: "Fail", NA: "데이터 부족", PENDING: "수집 중" };
const TONE: Record<AutoResult, string> = {
  PASS: "bg-success-subtle text-success",
  FAIL: "bg-danger-subtle text-danger",
  NA: "bg-muted text-muted-foreground",
  PENDING: "bg-muted text-muted-foreground",
};

/** 그래프 줄의 스크롤 위치 id (row 키에는 공백·| 가 있어 인코딩한다) */
export const autoRowId = (row: string) => `auto-row-${encodeURIComponent(row)}`;

export function scrollToAutoRow(row: string) {
  document.getElementById(autoRowId(row))?.scrollIntoView({ behavior: "smooth", block: "start" });
}

export function AutoBadge({ result, label }: { result: AutoResult; label?: string }) {
  return (
    <span className={clsx("inline-flex h-5 shrink-0 items-center rounded px-1.5 text-xs font-semibold", TONE[result])}>
      {label ?? LABEL[result]}
    </span>
  );
}

const failed = (r: AutoJudgmentRow): AutoCheck[] => r.checks.filter((c) => c.result === "FAIL");

/** 오른쪽 판정 패널 위: 전체 결과, Fail 개수, Fail 파라미터 목록 */
export function AutoSummary({ auto }: { auto: AutoJudgment }) {
  const fails = auto.rows.filter((r) => r.result === "FAIL");
  const na = auto.rows.filter((r) => r.result === "NA").length;
  return (
    <section aria-label="자동판정" className="flex flex-col gap-2 rounded-md border border-border p-3 text-sm">
      <div className="flex items-center gap-2">
        <span className="field-label">자동판정</span>
        <AutoBadge result={auto.result} label={auto.label} />
        <span className="tnum ml-auto text-xs text-muted-foreground">
          Fail {auto.fail_count} / 전체 {auto.total}{na ? ` · 데이터 부족 ${na}` : ""}
        </span>
      </div>
      {auto.note && <p className="text-xs text-muted-foreground">{auto.note}</p>}
      {fails.length > 0 && (
        <ul className="-mx-1.5 max-h-40 overflow-y-auto">
          {fails.map((r) => (
            <li key={r.row}>
              <button onClick={() => scrollToAutoRow(r.row)} title={r.step ?? undefined}
                className="flex w-full items-baseline gap-2 rounded px-1.5 py-1 text-left hover:bg-muted">
                <span className="shrink-0 font-medium">{r.title}</span>
                <span className="truncate text-xs text-danger">{failed(r).map((c) => c.label).join(" · ")}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">참고용입니다. 최종판정은 그래프를 보고 직접 내려 주세요.</p>
    </section>
  );
}

/** 그래프 줄 위: 결과 배지 + 걸린 검사 이름. 누르면 검사별 값·기준 표를 펼친다 */
export function AutoRowBar({ row }: { row: AutoJudgmentRow }) {
  const [open, setOpen] = useState(false);
  const hits = failed(row);
  return (
    <div className="mb-2">
      <button onClick={() => setOpen(!open)} aria-expanded={open}
        className="-mx-1.5 inline-flex max-w-full items-center gap-2 rounded-md px-1.5 py-1 text-sm hover:bg-muted">
        <span className="text-xs text-muted-foreground">자동판정</span>
        <AutoBadge result={row.result} />
        {hits.length > 0 && <span className="truncate text-xs text-danger">{hits.map((c) => c.label).join(" · ")}</span>}
        <span className="truncate text-xs text-muted-foreground">{row.title}{row.step ? ` · ${row.step}` : ""}</span>
        <ChevronDown size={14} strokeWidth={1.5} className={clsx("shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="surface mt-1 overflow-auto">
          <table className="data-table">
            <thead><tr><th>검사</th><th>값</th><th>Fail 기준</th><th>결과</th></tr></thead>
            <tbody>
              {row.checks.map((c) => (
                <tr key={c.name}>
                  <td className="font-medium">{c.label}</td>
                  <td className="tnum">{c.value ?? "-"}</td>
                  <td className="text-muted-foreground">{c.threshold ?? "-"}</td>
                  <td><AutoBadge result={c.result} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function OnlyFailToggle({ on, auto, onChange }: { on: boolean; auto: AutoJudgment; onChange: (on: boolean) => void }) {
  return (
    <button aria-pressed={on} onClick={() => onChange(!on)} title="단축키 F"
      className={clsx("btn btn-sm ml-auto", on && "border-primary bg-primary-subtle font-medium text-foreground")}>
      <ListFilter size={14} strokeWidth={1.5} />
      자동판정 Fail만 보기
      <span className="tnum text-muted-foreground">{auto.fail_count} / {auto.total}</span>
    </button>
  );
}

/** Fail만 보기인데 Fail 줄이 없을 때: 빈 화면 대신 안내와 '전체 보기' */
export function OnlyFailEmpty({ auto, onShowAll }: { auto: AutoJudgment; onShowAll: () => void }) {
  return (
    <div className="surface flex flex-col items-center gap-3 px-6 py-12 text-center text-sm">
      <p className="font-medium">자동판정 Fail 파라미터가 없습니다.</p>
      <p className="text-muted-foreground">
        자동판정 <AutoBadge result={auto.result} label={auto.label} /> · 파라미터 {auto.total}개
        {auto.note ? ` · ${auto.note}` : ""}
      </p>
      <button className="btn h-9" onClick={onShowAll}>전체 보기</button>
    </div>
  );
}
