// 디자인 시스템 v2 시안: 실제 목 데이터(변경점 관리)로 만든 판정 목록 한 장 + 판정 팝업 한 장 (5절 3번).
// 지금 화면(JudgePage, JudgmentDialog)은 고치지 않고, 같은 데이터·같은 ChartCard로 v2 모양만 보여 준다.
import { useMemo, useState } from "react";
import type { Data } from "plotly.js";
import {
  AlertCircle, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Columns3, Download, Filter, Inbox, RefreshCw, Search,
  Shapes, X,
} from "lucide-react";
import ChartCard from "@/components/common/ChartCard";
import StatsTable from "@/components/common/StatsTable";
import { usePopupCharts } from "@/components/common/chartStore";
import { assignColorSlots, colorFor, OTHER_LABEL, topCategories } from "@/lib/colorMap";
import { formatNumber } from "@/lib/format";
import { groupPoints, traceType, WEBGL_THRESHOLD } from "@/lib/groupTraces";
import { useItemDetail, useItems, useMeta } from "@/lib/queries";
import { defaultPeriod } from "@/lib/urlState";
import type { ChartSpec, Columnar, ItemRow, ProjectMeta } from "@/lib/types";
import { rcStyle } from "@/mocks/design/parts";
import { SYMBOLS } from "@/mocks/design/Tokens";

const CODE = "change_point";
/** 시안에서는 판정 색을 권장 값(4.2절)으로 바꿔 보여 준다. 실제 값은 프로젝트 config.py의 result_codes */
const RC_VAR: Record<string, string> = { OK: "var(--rc-ok)", NG: "var(--rc-ng)", HOLD: "var(--rc-hold)" };
const rcColor = (code: string) => RC_VAR[code] ?? "var(--muted-foreground)";

function Badge({ code, meta }: { code: string | null | undefined; meta: ProjectMeta }) {
  if (!code) return <span className="ds-badge ds-badge-neutral"><span className="ds-dot-hollow" />미판정</span>;
  const label = meta.result_codes.find((c) => c.code === code)?.label ?? code;
  return <span className="ds-badge ds-badge-rc" style={rcStyle(rcColor(code))}><span className="ds-dot" />{code} · {label}</span>;
}

type ListState = "data" | "loading" | "empty" | "error";

// ---------------------------------------------------------------- 판정 목록
export function JudgeListSample({ openKey, onOpen }: { openKey: string | null; onOpen: (key: string) => void }) {
  const meta = useMeta(CODE);
  const period = useMemo(() => defaultPeriod(60), []);
  const items = useItems(CODE, period);
  const [show, setShow] = useState<ListState>("data");
  const [status, setStatus] = useState("unjudged");
  const [headerFilter, setHeaderFilter] = useState(false);
  const [exporting, setExporting] = useState<"idle" | "busy" | "done" | "failed">("idle");
  // 엑셀 시안: 실제 파일은 백엔드가 만든다(excel-export-decision.md). 여기서는 버튼 상태와 알림 모양만 보여 준다.
  const exportExcel = (fail: boolean) => {
    setExporting("busy");
    window.setTimeout(() => setExporting(fail ? "failed" : "done"), 1200);
    window.setTimeout(() => setExporting("idle"), 5200);
  };
  if (!meta.data) return <div className="ds-card ds-card-body"><span className="ds-spinner" /></div>;
  const m = meta.data;
  const all = items.data?.rows ?? [];
  const rows = all.filter((r) => (status === "all" ? true : status === "unjudged" ? !r.judgment : r.judgment?.result_code === status));
  const cols = m.columns.slice(0, 7);
  const summary = items.data?.summary;
  const tiles: [string, string, number][] = [
    ["all", "전체", summary?.total ?? 0], ["unjudged", "미판정", summary?.unjudged ?? 0],
    ...m.result_codes.map((c): [string, string, number] => [c.code, c.label, summary?.by_code[c.code] ?? 0]),
  ];

  return (
    <div className="flex flex-col" style={{ gap: "var(--section-gap)" }}>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="ds-label">판정 대상</p>
          <h2 className="ds-text-xl mt-1">{m.name}</h2>
        </div>
        <div className="flex items-center gap-3">
          <span className="ds-label">시안 상태</span>
          <div className="ds-segment">
            {(["data", "loading", "empty", "error"] as ListState[]).map((s) => (
              <button key={s} aria-pressed={show === s} onClick={() => setShow(s)}>
                {{ data: "데이터", loading: "로딩", empty: "빈 결과", error: "오류" }[s]}
              </button>
            ))}
          </div>
          <span className="ds-text-xs ds-muted flex items-center gap-1.5"><span className="ds-dot" style={{ color: "var(--primary)" }} />실시간</span>
          <button className="ds-btn ds-btn-ghost ds-btn-icon" aria-label="새로고침" title="새로고침"><RefreshCw size={15} /></button>
        </div>
      </header>

      <div className="ds-card ds-stats" role="group" aria-label="판정 현황">
        {tiles.map(([k, l, v]) => (
          <button key={k} className="ds-stat" aria-pressed={status === k} onClick={() => setStatus(k)}>
            <span className="ds-label flex items-center gap-1.5">
              {RC_VAR[k] && <span className="ds-dot" style={{ color: rcColor(k) }} />}{l}
            </span>
            <span className="ds-text-2xl block">{show === "loading" ? <span className="ds-skeleton inline-block h-6 w-12 align-middle" /> : v}</span>
          </button>
        ))}
      </div>

      {/* 필터: 기간 + 멀티 선택 + 검색, 적용된 조건은 칩으로 */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="ds-field">
            <span className="ds-label">기간</span>
            <button className="ds-input ds-trigger w-auto min-w-60"><span className="ds-num">{period.from} – {period.to}</span><ChevronDown size={14} className="ds-muted" /></button>
          </label>
          <label className="ds-field">
            <span className="ds-label">영향공정</span>
            <button className="ds-input ds-trigger w-auto min-w-40">2개 선택 <ChevronDown size={14} className="ds-muted" /></button>
          </label>
          <label className="ds-field">
            <span className="ds-label">검색</span>
            <span className="relative">
              <Search size={14} className="ds-muted pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2" />
              <input className="ds-input w-56" style={{ paddingLeft: 30 }} placeholder="목록에서 찾기" />
            </span>
          </label>
          <button className="ds-btn ds-btn-primary">조회</button>
          <button className="ds-btn ds-btn-ghost ml-auto">필터 초기화</button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="ds-text-xs ds-muted mr-1">적용됨</span>
          <span className="ds-chip">상태: {tiles.find(([k]) => k === status)?.[1]}<button aria-label="빼기" onClick={() => setStatus("all")}><X size={10} /></button></span>
          <span className="ds-chip">영향공정: ETCH, CVD<button aria-label="빼기"><X size={10} /></button></span>
        </div>
      </div>

      {/* 표 도구 줄: 왼쪽 건수, 오른쪽 컬럼 표시 · 엑셀 (excel-export-decision.md 3.3절) */}
      <div className="flex flex-wrap items-center gap-2" style={{ marginBottom: "calc(var(--section-gap) * -0.5)" }}>
        <span className="ds-text-sm"><b className="ds-num font-semibold">{rows.length}</b><span className="ds-muted">건</span></span>
        <label className="ds-text-xs ds-muted ml-4 flex items-center gap-2" title="9절 질문 6: 필요 여부 확인 대기">
          <span className="ds-check" data-checked={headerFilter} onClick={() => setHeaderFilter(!headerFilter)} role="checkbox" aria-checked={headerFilter}>
            {headerFilter && <Filter size={9} strokeWidth={3} />}
          </span>
          머리글 필터 시안 보기 <span className="ds-badge ds-badge-neutral">확인 대기</span>
        </label>
        <div className="ml-auto flex items-center gap-2">
          <button className="ds-btn ds-btn-sm"><Columns3 size={13} /> 컬럼</button>
          <button className="ds-btn ds-btn-sm" disabled={exporting === "busy"} onClick={() => exportExcel(false)}
            title="지금 보이는 목록(필터·검색·정렬·표시 컬럼)을 그대로 내려받습니다">
            {exporting === "busy" ? <span className="ds-spinner" style={{ width: 12, height: 12 }} /> : <Download size={13} />}
            {exporting === "busy" ? "만드는 중…" : "엑셀"}
          </button>
          <button className="ds-btn ds-btn-ghost ds-btn-sm" disabled={exporting === "busy"} onClick={() => exportExcel(true)}>실패 모양 보기</button>
        </div>
      </div>

      <div className="ds-card relative overflow-auto" style={{ maxHeight: 520 }}>
        <table className="ds-table">
          <thead>
            <tr>
              <th>판정</th>
              {cols.map((c, i) => (
                <th key={c.name} className={c.kind === "number" ? "ds-num" : undefined}>
                  <span className="inline-flex items-center gap-1">
                    {c.label}
                    {headerFilter && (
                      <button className="ds-btn ds-btn-ghost ds-btn-icon" aria-label={`${c.label} 필터`}
                        style={{ width: 20, height: 20, color: i === 1 ? "var(--primary)" : undefined }}>
                        <Filter size={11} fill={i === 1 ? "currentColor" : "none"} />
                      </button>
                    )}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {show === "loading" && Array.from({ length: 8 }, (_, i) => (
              <tr key={i} style={{ cursor: "default" }}>
                <td><span className="ds-skeleton block h-4 w-20" /></td>
                {cols.map((c, j) => <td key={c.name}><span className="ds-skeleton block h-3" style={{ width: `${40 + ((i + j) * 17) % 50}%`, marginLeft: c.kind === "number" ? "auto" : undefined }} /></td>)}
              </tr>
            ))}
            {show === "data" && rows.map((r) => (
              <tr key={r.target_key} aria-selected={r.target_key === openKey} onClick={() => onOpen(r.target_key)}>
                <td><Badge code={r.judgment?.result_code} meta={m} /></td>
                {cols.map((c) => <Cell key={c.name} row={r} col={c} />)}
              </tr>
            ))}
          </tbody>
        </table>
        {show === "empty" && (
          <div className="ds-empty"><Inbox size={22} /><p className="ds-text-sm">조건에 맞는 항목이 없습니다</p>
            <p className="ds-text-xs">기간을 넓히거나 필터를 줄여 보세요.</p><button className="ds-btn ds-btn-sm">필터 초기화</button></div>
        )}
        {show === "error" && (
          <div className="ds-empty"><AlertCircle size={22} style={{ color: "var(--danger)" }} /><p className="ds-text-sm" style={{ color: "var(--foreground)" }}>목록을 불러오지 못했습니다</p>
            <p className="ds-text-xs">원본 시스템 응답이 늦습니다 (UPSTREAM_TIMEOUT).</p><button className="ds-btn ds-btn-sm">다시 시도</button></div>
        )}
      </div>
      {exporting === "done" && (
        <div className="ds-raised ds-toast fixed right-6 bottom-6 z-50" role="status">
          <CheckCircle2 size={16} className="mt-0.5 flex-none" style={{ color: "var(--success)" }} />
          <div className="flex-1"><p className="font-semibold">엑셀 파일을 만들었습니다</p>
            <p className="ds-text-xs ds-muted">{m.name}_판정대상_{period.to.replace(/-/g, "")}_0900.xlsx · {rows.length}행 · 다운로드 기록이 남습니다</p></div>
        </div>
      )}
      {exporting === "failed" && (
        <div className="ds-raised ds-toast fixed right-6 bottom-6 z-50" role="alert">
          <AlertCircle size={16} className="mt-0.5 flex-none" style={{ color: "var(--danger)" }} />
          <div className="flex-1"><p className="font-semibold">엑셀을 만들지 못했습니다</p>
            <p className="ds-text-xs ds-muted">한 번에 10,000행까지 받을 수 있습니다. 조건을 좁혀 주세요.</p></div>
          <button className="ds-btn ds-btn-ghost ds-btn-sm" onClick={() => setExporting("idle")}>닫기</button>
        </div>
      )}
      <p className="ds-text-xs ds-muted">행을 누르면 아래 팝업 시안이 그 항목으로 바뀐다 · 표 행 높이는 밀도 설정(--row-h)을 따른다</p>
    </div>
  );
}

function Cell({ row, col }: { row: ItemRow; col: ProjectMeta["columns"][number] }) {
  const v = row[col.name];
  if (col.kind === "number") return <td className="ds-num">{formatNumber(v, col.digits)}</td>;
  if (col.kind === "date") return <td className="ds-muted" style={{ fontVariantNumeric: "tabular-nums" }}>{String(v ?? "").slice(0, 16).replace("T", " ")}</td>;
  return <td className={col.name.toLowerCase().includes("no") ? "ds-mono" : undefined}>{String(v ?? "")}</td>;
}

// ---------------------------------------------------------------- 판정 팝업
export function JudgmentPopupSample({ itemKey }: { itemKey: string | null }) {
  const meta = useMeta(CODE);
  const detail = useItemDetail(CODE, itemKey);
  const { colorBy, setColorBy } = usePopupCharts();
  const [shapes, setShapes] = useState(true);
  const [picked, setPicked] = useState<string | null>(null);
  const [comment, setComment] = useState("");
  const [legendOpen, setLegendOpen] = useState(false);
  if (!meta.data) return null;
  const m = meta.data;
  const dirty = picked !== null || comment !== "";

  // 시안은 첫 그룹의 두 줄만 보여 준다 (스캐터 | 박스 | 통계 요약)
  const charts = detail.data?.charts ?? [];
  const rows = [...new Set(charts.map((c) => c.row).filter(Boolean))].slice(0, 2) as string[];
  const label = (k: string) => m.color_by_labels?.[k] ?? m.columns.find((c) => c.name === k)?.label ?? k;

  return (
    <div className="ds-dialog flex flex-col overflow-hidden" style={{ height: 780 }} role="dialog" aria-label="판정 팝업 시안">
      {/* 머리: 항목 이름 · 이동 · 저장 안 됨 · 닫기 */}
      <div className="flex items-center gap-3 px-5" style={{ height: 56, borderBottom: "1px solid var(--border)" }}>
        <div className="min-w-0">
          <p className="ds-label">{m.name}</p>
          <p className="ds-text-lg truncate">{itemKey ? itemKey.replace(/^[A-Z_]+=/, "PUB No ") : "목록에서 항목을 고르세요"}</p>
        </div>
        {detail.data && <Badge code={detail.data.judgment?.result_code} meta={m} />}
        {dirty && <span className="ds-badge ds-badge-warning">저장 안 됨</span>}
        <div className="ml-auto flex items-center gap-1">
          <button className="ds-btn ds-btn-sm"><ChevronLeft size={14} /> 이전 <span className="ds-kbd">←</span></button>
          <button className="ds-btn ds-btn-sm">다음 <ChevronRight size={14} /> <span className="ds-kbd">→</span></button>
          <button className="ds-btn ds-btn-ghost ds-btn-icon" aria-label="닫기"><X size={16} /></button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        {/* 그래프 영역 */}
        <div className="min-w-0 flex-1 overflow-y-auto">
          <div className="sticky top-0 z-20 flex items-center gap-3 px-5" style={{ height: 52, background: "var(--background)", borderBottom: "1px solid var(--border)" }}>
            <span className="ds-label">범례 기준</span>
            <div className="relative">
              <button className="ds-input ds-trigger w-44" onClick={() => setLegendOpen(!legendOpen)}>
                {colorBy ? label(colorBy) : "없음"} <ChevronDown size={14} className="ds-muted" />
              </button>
              {legendOpen && (
                <div className="ds-raised ds-menu absolute z-30 mt-1 w-44" role="listbox" onMouseLeave={() => setLegendOpen(false)}>
                  {m.color_by.map((o) => (
                    <div key={o} className="ds-menu-item" role="option" aria-selected={colorBy === o}
                      onClick={() => { setColorBy(o); setLegendOpen(false); }}>{label(o)}</div>
                  ))}
                </div>
              )}
            </div>
            <div className="ds-segment" title="스캐터 점을 범례 값마다 다른 모양으로 (4.4절)">
              <button aria-pressed={shapes} onClick={() => setShapes(true)}><Shapes size={12} className="mr-1 inline" />모양 구분</button>
              <button aria-pressed={!shapes} onClick={() => setShapes(false)}>색만</button>
            </div>
          </div>
          <div className="flex flex-col gap-4 p-5">
            {!detail.data && itemKey && (
              <div className="grid grid-cols-[2fr_1fr_1.7fr] gap-4">
                {[0, 1, 2].map((i) => <div key={i} className="ds-card ds-card-body flex flex-col gap-2"><span className="ds-skeleton h-3 w-24" /><span className="ds-skeleton h-56" /></div>)}
              </div>
            )}
            {detail.data && rows.map((row) => {
              const rc = charts.filter((c) => c.row === row);
              return (
                <div key={row} className="grid gap-4" style={{ gridTemplateColumns: rc.map((c) => (c.kind === "scatter" ? "minmax(0,2fr)" : c.kind === "stats" ? "minmax(0,1.7fr)" : "minmax(0,1fr)")).join(" ") }}>
                  {rc.map((c) => {
                    const data = detail.data!.datasets[c.data_ref ?? ""] ?? null;
                    if (c.kind === "stats") return <StatsTable key={`${itemKey}:${c.id}`} chart={c} data={data} height={280} />;
                    if (c.kind === "scatter" && data) {
                      return <ChartCard key={`${itemKey}:${c.id}:${shapes}:${colorBy}`} chart={shapedScatter(c, data, colorBy, shapes)} data={data} height={280} />;
                    }
                    return <ChartCard key={`${itemKey}:${c.id}`} chart={c} data={data} height={280} />;
                  })}
                </div>
              );
            })}
          </div>
        </div>

        {/* 판정 패널 */}
        <aside className="flex w-80 flex-none flex-col gap-4 p-5" style={{ borderLeft: "1px solid var(--border)", background: "var(--surface)" }}>
          <p className="ds-text-lg">판정</p>
          <div className="flex flex-col gap-2">
            {m.result_codes.map((r, i) => (
              <button key={r.code} className="ds-judge-btn" style={rcStyle(rcColor(r.code))} aria-pressed={picked === r.code}
                onClick={() => setPicked(picked === r.code ? null : r.code)}>
                <span className="ds-dot" />{r.code} · {r.label}<span className="ds-kbd">{i + 1}</span>
              </button>
            ))}
          </div>
          <label className="ds-field">
            <span className="ds-label">코멘트 {picked === "NG" && <span style={{ color: "var(--danger)" }}>(NG는 필수)</span>}</span>
            <textarea className="ds-input" rows={4} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="판정 근거" />
          </label>
          <div className="flex gap-2">
            <button className="ds-btn ds-btn-primary flex-1" disabled={!picked || (picked === "NG" && !comment.trim())}>
              저장하고 다음 <span className="ds-kbd" style={{ borderColor: "transparent", color: "inherit" }}>Ctrl ↵</span>
            </button>
          </div>
          <div className="ds-divider" />
          <div className="flex flex-col gap-2">
            <p className="ds-label">판정 이력</p>
            {detail.data?.judgment ? (
              <div className="ds-text-sm flex items-center gap-2">
                <Badge code={detail.data.judgment.result_code} meta={m} />
                <span className="ds-muted ds-text-xs">{detail.data.judgment.judged_by_name} · v{detail.data.judgment.version}</span>
              </div>
            ) : <p className="ds-text-xs ds-muted">아직 판정이 없습니다.</p>}
          </div>
        </aside>
      </div>
    </div>
  );
}

/**
 * 4.4절 시안: 범례 값마다 색 + 마커 모양. 모양은 색 자리(assignColorSlots)에 묶는다.
 * 확정 후에는 ChartCard 안으로 옮긴다 (지금은 figure로 만들어 ChartCard에 넘긴다).
 */
function shapedScatter(c: ChartSpec, data: Columnar, colorBy: string | null, shapes: boolean): ChartSpec {
  const keep = colorBy ? topCategories(data[colorBy] ?? []) : undefined;
  const slots = assignColorSlots(keep ?? []);
  const groups = groupPoints(data, c.x, c.y ?? "", colorBy, keep);
  const total = groups.reduce((n, g) => n + g.y.length, 0);
  const traces: Data[] = groups.map((g) => {
    const other = g.name === OTHER_LABEL;
    const slot = slots.get(g.name) ?? 0;
    return {
      type: traceType(total), mode: "markers", name: g.name, x: g.x, y: g.y,
      marker: {
        color: colorFor(g.name, slots),
        symbol: !shapes ? "circle" : other ? "circle-open" : SYMBOLS[slot],
        size: shapes ? 6 : 4,
        opacity: total >= WEBGL_THRESHOLD ? 0.7 : 1,
      },
      hovertemplate: `${c.x_label ?? c.x}: %{x}<br>${c.y_label ?? c.y}: %{y}<extra>%{fullData.name}</extra>`,
    } as Data;
  });
  return {
    ...c, kind: "figure",
    figure: { data: traces, layout: { ...(c.figure?.layout ?? {}), legend: { itemsizing: "constant" }, xaxis: { title: { text: c.x_label ?? "" } } } },
  };
}
