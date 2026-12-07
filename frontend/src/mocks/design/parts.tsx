// 디자인 시스템 v2 시안: 기본 부품 견본 (design-system-v2.md 6.1절). 미리보기(/__design) 전용.
// 실제 부품(components/ui/)은 결정 확정 후 만든다. 여기서는 모양·상태·밀도만 확인한다 (열린 상태를 그대로 펼쳐 보인다).
import { useState, type CSSProperties, type ReactNode } from "react";
import {
  AlertCircle, AlertTriangle, Calendar, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Info,
  Inbox, MoreHorizontal, RefreshCw, Search, X,
} from "lucide-react";

// ---------------------------------------------------------------- 공용
export function Section({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h3 className="ds-text-lg">{title}</h3>
        {note && <p className="ds-text-sm ds-muted mt-0.5">{note}</p>}
      </div>
      {children}
    </section>
  );
}

/** --rc 변수로 판정 색을 넘긴다 (판정 색은 프로젝트 meta의 result_codes에서 온다) */
export const rcStyle = (color: string) => ({ "--rc": color }) as CSSProperties;

export const RESULT_CODES = [
  { code: "OK", label: "이상 없음", color: "var(--rc-ok)", key: "1" },
  { code: "NG", label: "이상 있음", color: "var(--rc-ng)", key: "2" },
  { code: "HOLD", label: "재확인", color: "var(--rc-hold)", key: "3" },
];

export function RcBadge({ code }: { code: string | null }) {
  const rc = RESULT_CODES.find((r) => r.code === code);
  if (!rc) return <span className="ds-badge ds-badge-neutral"><span className="ds-dot-hollow" />미판정</span>;
  return <span className="ds-badge ds-badge-rc" style={rcStyle(rc.color)}><span className="ds-dot" />{rc.code} · {rc.label}</span>;
}

/** 스캐터 마커 모양 (4.4절) 견본 */
export function SymbolIcon({ symbol, color, size = 12 }: { symbol: string; color: string; size?: number }) {
  const s = size;
  const h = s / 2;
  const shape = (() => {
    switch (symbol) {
      case "square": return <rect x={1.5} y={1.5} width={s - 3} height={s - 3} fill={color} />;
      case "diamond": return <polygon points={`${h},0.5 ${s - 0.5},${h} ${h},${s - 0.5} 0.5,${h}`} fill={color} />;
      case "triangle-up": return <polygon points={`${h},0.5 ${s - 0.5},${s - 1} 0.5,${s - 1}`} fill={color} />;
      case "triangle-down": return <polygon points={`0.5,1 ${s - 0.5},1 ${h},${s - 0.5}`} fill={color} />;
      case "x": return <path d={`M2 2L${s - 2} ${s - 2}M${s - 2} 2L2 ${s - 2}`} stroke={color} strokeWidth={2.2} />;
      case "circle-open": return <circle cx={h} cy={h} r={h - 1.5} fill="none" stroke={color} strokeWidth={1.5} />;
      default: return <circle cx={h} cy={h} r={h - 1} fill={color} />;
    }
  })();
  return <svg width={s} height={s} viewBox={`0 0 ${s} ${s}`} aria-hidden>{shape}</svg>;
}

// ---------------------------------------------------------------- 부품 견본 한 벌 (네 조합 패널마다 하나)
export function ComponentSheet() {
  const [tab, setTab] = useState("list");
  const [seg, setSeg] = useState("comfortable");
  const [picked, setPicked] = useState<string | null>("OK");
  return (
    <div className="flex flex-col gap-6">
      <Section title="Button">
        <div className="flex flex-wrap items-center gap-2">
          <button className="ds-btn ds-btn-primary">저장</button>
          <button className="ds-btn">취소</button>
          <button className="ds-btn ds-btn-ghost">더 보기</button>
          <button className="ds-btn ds-btn-danger">내리기</button>
          <button className="ds-btn" disabled>비활성</button>
          <button className="ds-btn ds-btn-sm">작게</button>
          <button className="ds-btn ds-btn-ghost ds-btn-icon" aria-label="메뉴"><MoreHorizontal size={16} /></button>
        </div>
      </Section>

      <Section title="Input · Label · 오류">
        <div className="grid grid-cols-2 gap-3">
          <label className="ds-field"><span className="ds-label">제목</span><input className="ds-input" placeholder="입력하세요" /></label>
          <label className="ds-field">
            <span className="ds-label">Lot ID</span>
            <input className="ds-input" aria-invalid="true" defaultValue="A12" />
            <span className="ds-error-text"><AlertCircle size={12} /> 6자리로 입력해 주세요</span>
          </label>
          <label className="ds-field col-span-2">
            <span className="ds-label">코멘트</span>
            <textarea className="ds-input" placeholder="판정 근거를 적어 주세요" />
            <span className="ds-help">최대 2,000자</span>
          </label>
        </div>
      </Section>

      <Section title="Select · Combobox(멀티 선택) · DateRangePicker" note="열린 상태를 펼쳐 보인다. 네이티브 select·date 입력을 대체한다.">
        <div className="grid grid-cols-2 items-start gap-3">
          <div className="ds-field">
            <span className="ds-label">범례 기준</span>
            <button className="ds-input ds-trigger">사전공정 장비 <ChevronDown size={14} className="ds-muted" /></button>
            <div className="ds-raised ds-menu" role="listbox">
              {["변경 전/후", "사전공정 장비", "사전공정 RCP", "Chamber"].map((o, i) => (
                <div key={o} className="ds-menu-item" role="option" aria-selected={i === 1} data-active={i === 2}>
                  <span className="w-4">{i === 1 && <Check size={14} />}</span>{o}
                </div>
              ))}
            </div>
          </div>
          <div className="ds-field">
            <span className="ds-label">장비</span>
            <div className="ds-input flex h-auto min-h-9 flex-wrap items-center gap-1 py-1">
              <span className="ds-chip">EQ01<button aria-label="EQ01 빼기"><X size={10} /></button></span>
              <span className="ds-chip">EQ04<button aria-label="EQ04 빼기"><X size={10} /></button></span>
              <span className="ds-text-sm ds-muted pl-1">검색…</span>
            </div>
            <div className="ds-raised ds-menu">
              <div className="flex items-center gap-2 px-2 pb-1"><Search size={13} className="ds-muted" /><span className="ds-text-sm ds-muted">EQ</span></div>
              <div className="ds-menu-sep" />
              {["EQ01", "EQ02", "EQ03", "EQ04"].map((o) => {
                const on = o === "EQ01" || o === "EQ04";
                return (
                  <div key={o} className="ds-menu-item" data-active={o === "EQ02"}>
                    <span className="ds-check" data-checked={on}>{on && <Check size={11} strokeWidth={3} />}</span>{o}
                  </div>
                );
              })}
            </div>
          </div>
          <div className="ds-field col-span-2">
            <span className="ds-label">기간</span>
            <div className="flex items-start gap-3">
              <button className="ds-input ds-trigger w-auto min-w-64">
                <span className="ds-num">2026-11-06 – 2026-12-06</span><Calendar size={14} className="ds-muted" />
              </button>
              <MiniCalendar />
            </div>
          </div>
        </div>
      </Section>

      <Section title="Tabs · SegmentedControl">
        <div className="flex flex-col gap-3">
          <div className="ds-tabs" role="tablist">
            {[["list", "판정 대상"], ["history", "판정 이력"], ["voc", "VOC"]].map(([k, l]) => (
              <button key={k} className="ds-tab" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>
            ))}
          </div>
          <div className="flex items-center gap-3">
            <span className="ds-label">밀도</span>
            <div className="ds-segment">
              {[["comfortable", "보통"], ["compact", "촘촘"]].map(([k, l]) => (
                <button key={k} aria-pressed={seg === k} onClick={() => setSeg(k)}>{l}</button>
              ))}
            </div>
          </div>
        </div>
      </Section>

      <Section title="Badge" note="상태 색(시스템)과 판정 색(result_codes)을 나란히 둔다. 판정 뱃지는 항상 글자와 함께.">
        <div className="flex flex-wrap gap-2">
          <span className="ds-badge ds-badge-info"><Info size={12} />안내</span>
          <span className="ds-badge ds-badge-success"><CheckCircle2 size={12} />완료</span>
          <span className="ds-badge ds-badge-warning"><AlertTriangle size={12} />지연</span>
          <span className="ds-badge ds-badge-danger"><AlertCircle size={12} />실패</span>
          <span className="ds-badge ds-badge-neutral">대기</span>
        </div>
        <div className="flex flex-wrap gap-2">
          {[...RESULT_CODES.map((r) => r.code), null].map((c) => <RcBadge key={c ?? "none"} code={c} />)}
        </div>
      </Section>

      <Section title="판정 버튼" note="선택하면 판정 색으로 채우고, 선택 전에는 색 점 + 글자. 숫자 키로 고른다.">
        <div className="grid grid-cols-3 gap-2">
          {RESULT_CODES.map((r) => (
            <button key={r.code} className="ds-judge-btn" style={rcStyle(r.color)} aria-pressed={picked === r.code}
              onClick={() => setPicked(picked === r.code ? null : r.code)}>
              <span className="ds-dot" />{r.code}<span className="ds-kbd">{r.key}</span>
            </button>
          ))}
        </div>
      </Section>

      <Section title="Alert · Toast · Tooltip">
        <div className="flex flex-col gap-2">
          <div className="ds-alert ds-alert-info"><Info size={16} /><span>원본 데이터는 매일 07:00에 적재됩니다.</span></div>
          <div className="ds-alert ds-alert-warning"><AlertTriangle size={16} /><span>저장하지 않은 판정이 있습니다.</span></div>
          <div className="ds-alert ds-alert-danger"><AlertCircle size={16} /><span>원본 시스템 응답이 늦습니다. 잠시 후 다시 시도해 주세요.</span></div>
        </div>
        <div className="flex flex-wrap items-start gap-4">
          <div className="ds-raised ds-toast" role="status">
            <CheckCircle2 size={16} className="mt-0.5 flex-none" style={{ color: "var(--success)" }} />
            <div className="flex-1"><p className="font-semibold">판정을 저장했습니다</p><p className="ds-text-xs ds-muted">PUB-00002 · NG · 다음 항목으로 이동</p></div>
            <button className="ds-btn ds-btn-ghost ds-btn-sm">되돌리기</button>
          </div>
          <div className="flex flex-col items-center gap-1">
            <span className="ds-tooltip">새로고침 (R)</span>
            <button className="ds-btn ds-btn-ghost ds-btn-icon" aria-label="새로고침"><RefreshCw size={14} /></button>
          </div>
        </div>
      </Section>

      <Section title="DropdownMenu · AlertDialog">
        <div className="flex flex-wrap items-start gap-4">
          <div className="ds-raised ds-menu">
            <div className="ds-menu-item">컬럼 표시</div>
            <div className="ds-menu-item" data-active>엑셀로 내려받기</div>
            <div className="ds-menu-sep" />
            <div className="ds-menu-item" style={{ color: "var(--danger)" }}>판정 취소</div>
          </div>
          <div className="ds-dialog w-80" role="alertdialog" aria-label="저장하지 않고 닫기">
            <div className="ds-card-body flex flex-col gap-1.5">
              <p className="ds-text-lg">저장하지 않고 닫을까요?</p>
              <p className="ds-text-sm ds-muted">선택한 판정(NG)과 코멘트가 사라집니다.</p>
            </div>
            <div className="ds-card-foot"><button className="ds-btn">계속 판정</button><button className="ds-btn ds-btn-danger">닫기</button></div>
          </div>
        </div>
      </Section>

      <Section title="로딩 · 빈 결과 · 오류" note="세 상태를 모양으로 구분한다 (지금은 모두 글자 한 줄).">
        <div className="grid grid-cols-3 gap-3">
          <div className="ds-card ds-card-body flex flex-col gap-2" aria-label="로딩">
            <div className="flex items-center gap-2 ds-text-xs ds-muted"><span className="ds-spinner" />불러오는 중</div>
            {[80, 60, 70].map((w) => <div key={w} className="ds-skeleton h-3" style={{ width: `${w}%` }} />)}
          </div>
          <div className="ds-card ds-empty"><Inbox size={20} /><span className="ds-text-sm">조건에 맞는 항목이 없습니다</span><button className="ds-btn ds-btn-sm">필터 초기화</button></div>
          <div className="ds-card ds-empty"><AlertCircle size={20} style={{ color: "var(--danger)" }} /><span className="ds-text-sm">불러오지 못했습니다</span><button className="ds-btn ds-btn-sm">다시 시도</button></div>
        </div>
      </Section>

      <Section title="StatTile · 표 (밀도 적용)">
        <div className="ds-card overflow-hidden">
          <div className="ds-stats border-b" style={{ borderColor: "var(--border)" }}>
            {[["전체", 39], ["미판정", 19], ["OK", 14], ["NG", 4], ["HOLD", 2]].map(([l, v], i) => (
              <div key={l} className="ds-stat" aria-pressed={i === 1}>
                <span className="ds-label flex items-center gap-1.5">
                  {i > 1 && <span className="ds-dot" style={{ color: RESULT_CODES[i - 2].color }} />}{l}
                </span>
                <span className="ds-text-2xl block">{v}</span>
              </div>
            ))}
          </div>
          <table className="ds-table">
            <thead><tr><th>PUB No</th><th>장비</th><th className="ds-num">Δ평균 (Å)</th><th>판정</th></tr></thead>
            <tbody>
              {[["PUB-00002", "EQ02", 3.42, "NG"], ["PUB-00005", "EQ01", -0.18, null], ["PUB-00007", "EQ04", 0.51, "OK"], ["PUB-00011", "EQ03", 1.07, "HOLD"]].map(([k, e, v, c], i) => (
                <tr key={String(k)} aria-selected={i === 1}>
                  <td className="ds-mono">{k}</td><td>{e}</td><td className="ds-num">{Number(v).toFixed(2)}</td><td><RcBadge code={c as string | null} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </div>
  );
}

function MiniCalendar() {
  const blanks = 2; // 2026-12-01은 화요일 → 일요일 시작 달력에서 앞 2칸이 빈다 (견본용 고정 달력)
  const days = Array.from({ length: 31 }, (_, i) => i + 1);
  return (
    <div className="ds-raised p-3">
      <div className="mb-2 flex items-center justify-between">
        <button className="ds-btn ds-btn-ghost ds-btn-sm ds-btn-icon" aria-label="이전 달"><ChevronLeft size={14} /></button>
        <span className="ds-text-sm font-semibold">2026년 12월</span>
        <button className="ds-btn ds-btn-ghost ds-btn-sm ds-btn-icon" aria-label="다음 달"><ChevronRight size={14} /></button>
      </div>
      <div className="grid grid-cols-7 gap-0.5 text-center ds-text-xs">
        {["일", "월", "화", "수", "목", "금", "토"].map((d) => <span key={d} className="ds-muted py-1">{d}</span>)}
        {Array.from({ length: blanks }, (_, i) => <span key={`e${i}`} />)}
        {days.map((d) => {
          const end = d === 6;
          const inRange = d < 6;
          return (
            <span key={d} className="ds-num flex size-7 items-center justify-center rounded"
              style={end ? { background: "var(--primary)", color: "var(--primary-foreground)", fontWeight: 600 }
                : inRange ? { background: "var(--primary-subtle)" } : undefined}>
              {d}
            </span>
          );
        })}
      </div>
    </div>
  );
}
