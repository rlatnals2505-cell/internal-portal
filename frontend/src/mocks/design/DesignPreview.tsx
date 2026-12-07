// 디자인 시스템 v2 시안 화면 (/__design). docs/decisions/design-system-v2.md 5절.
// - UI 미리보기(mode=mock)에서만 연결된다. 운영 빌드에는 이 파일과 design-v2.css가 들어가지 않는다.
// - 2026-12-06 확정. 토큰은 운영 styles.css에도 반영됐다(7절 2단계). 기본 부품(3단계)은 아직 이 시안에만 있다.
import { useEffect, useMemo, useState, type MouseEvent } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import "@/mocks/design/design-v2.css";
import { usePopupCharts } from "@/components/common/chartStore";
import { useItems, useMeta } from "@/lib/queries";
import { useTheme, type ThemeMode } from "@/lib/theme";
import { defaultPeriod } from "@/lib/urlState";
import { ComponentSheet } from "@/mocks/design/parts";
import { JudgeListSample, JudgmentPopupSample } from "@/mocks/design/Samples";
import { TokenPanel, TypeScale, type Theme } from "@/mocks/design/Tokens";

type Density = "comfortable" | "compact";
const COMBOS: [Theme, Density][] = [["light", "comfortable"], ["dark", "comfortable"], ["light", "compact"], ["dark", "compact"]];
const THEME_LABEL: Record<Theme, string> = { light: "라이트", dark: "다크" };
const DENSITY_LABEL: Record<Density, string> = { comfortable: "보통 (행 40px)", compact: "촘촘 (행 32px)" };

/** docs/decisions/design-system-v2.md 9절 (2026-12-06 기준) */
const DECISIONS: [string, string, "확정" | "확인 대기"][] = [
  ["바탕 톤", "무채색 (이 시안의 회색 12단계)", "확정"],
  ["강조색", "딥 네이비 유지. 회사 대표 색이 정해지면 --primary만 교체", "확정"],
  ["표 기본 밀도", "보통(행 40px). 사용자가 촘촘으로 바꿀 수 있음", "확정"],
  ["부품 기반", "Radix + shadcn 방식. 사내 npm 미러 확인 전까지 3단계(기본 부품) 보류", "확인 대기"],
  ["판정 색 권장 값", "권장 표 공지 + _template/config.py 기본값 변경(반영함). 기존 프로젝트는 담당자가 확인 후 변경", "확정"],
  ["엑셀 다운로드", "판정 대상 화면에 구현함(openpyxl 미러 확인). 판정 이력은 이력 목록 API 이후", "확정"],
  ["컬럼 머리글 필터", "필요 여부 미정. 위 목록의 '머리글 필터 시안 보기'로 모양을 비교", "확인 대기"],
  ["마커 모양 기준", "색과 같은 범례 기준에 모양을 함께 바꾼다 (위 팝업의 '모양 구분')", "확정"],
];

export default function DesignPreview() {
  const { mode, setMode } = useTheme();
  const [density, setDensity] = useState<Density>("comfortable");
  const resetCharts = usePopupCharts((s) => s.reset);
  const meta = useMeta("change_point");
  const period = useMemo(() => defaultPeriod(60), []);
  const items = useItems("change_point", period);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const firstKey = items.data?.rows.find((r) => r.judgment == null)?.target_key ?? items.data?.rows[0]?.target_key ?? null;

  // 이 화면에 있는 동안만 <html>에 v2 토큰을 건다 (Plotly가 <html>의 색 변수를 읽는다). 나가면 원래대로.
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-ds-v2", "");
    useTheme.getState().setMode(useTheme.getState().mode, false); // 차트가 새 색을 다시 읽도록
    return () => {
      root.removeAttribute("data-ds-v2");
      root.removeAttribute("data-density");
      useTheme.getState().setMode(useTheme.getState().mode, false);
    };
  }, []);
  useEffect(() => { document.documentElement.setAttribute("data-density", density); }, [density]);
  useEffect(() => resetCharts(meta.data?.default_color_by || null), [resetCharts, meta.data?.default_color_by]);

  return (
    <div className="ds-v2 ds-page" data-density={density}>
      <header className="sticky top-0 z-40" style={{ background: "var(--surface)", borderBottom: "1px solid var(--border)" }}>
        <div className="ds-container flex items-center gap-4" style={{ height: 56 }}>
          <Link to="/" className="ds-btn ds-btn-ghost ds-btn-sm"><ArrowLeft size={14} /> 포털</Link>
          <div>
            <p className="ds-text-lg">디자인 시스템 v2 시안</p>
          </div>
          <span className="ds-badge ds-badge-success">확정 · 토큰 운영 반영 · 부품 보류</span>
          <nav className="ds-text-sm ml-4 flex gap-4">
            <a href="#tokens" className="ds-muted hover:underline" onClick={(e) => jump(e, "tokens")}>토큰</a>
            <a href="#parts" className="ds-muted hover:underline" onClick={(e) => jump(e, "parts")}>기본 부품</a>
            <a href="#screens" className="ds-muted hover:underline" onClick={(e) => jump(e, "screens")}>실제 화면</a>
            <a href="#decide" className="ds-muted hover:underline" onClick={(e) => jump(e, "decide")}>남은 결정</a>
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <span className="ds-label">테마</span>
            <div className="ds-segment">
              {(["light", "dark", "system"] as ThemeMode[]).map((t) => (
                <button key={t} aria-pressed={mode === t} onClick={() => setMode(t, false)}>
                  {{ light: "라이트", dark: "다크", system: "시스템" }[t]}
                </button>
              ))}
            </div>
            <span className="ds-label">밀도</span>
            <div className="ds-segment">
              {(["comfortable", "compact"] as Density[]).map((d) => (
                <button key={d} aria-pressed={density === d} onClick={() => setDensity(d)}>{d === "comfortable" ? "보통" : "촘촘"}</button>
              ))}
            </div>
          </div>
        </div>
      </header>

      <main className="ds-container flex flex-col pt-8 pb-24" style={{ gap: "var(--section-gap-lg)" }}>
        <p className="ds-text-sm ds-muted max-w-[72ch]">
          docs/decisions/design-system-v2.md 4절 토큰 초안과 6절 부품을 그대로 그려 본 화면이다. 값은 design-v2.css 한 곳에 있고,
          이 화면 밖(지금의 포털 화면)은 바뀌지 않는다. 대비 값은 화면에 적용된 색으로 직접 잰다(✓ 기준 통과, ✕ 미달).
        </p>

        <section id="tokens" className="flex flex-col gap-4">
          <h2 className="ds-text-xl">1. 토큰</h2>
          <div className="grid gap-4 xl:grid-cols-2">
            <TokenPanel theme="light" />
            <TokenPanel theme="dark" />
          </div>
          <TypeScale />
        </section>

        <section id="parts" className="flex flex-col gap-4">
          <h2 className="ds-text-xl">2. 기본 부품 — 라이트·다크 × 보통·촘촘</h2>
          <div className="grid gap-4 2xl:grid-cols-2">
            {COMBOS.map(([t, d]) => (
              <div key={`${t}-${d}`} className="ds-v2 flex flex-col gap-4 p-5" data-theme={t} data-density={d}
                style={{ border: "1px solid var(--border)", borderRadius: "var(--radius-card)" }}>
                <p className="ds-label">{THEME_LABEL[t]} · {DENSITY_LABEL[d]}</p>
                <ComponentSheet />
              </div>
            ))}
          </div>
        </section>

        <section id="screens" className="flex flex-col gap-4">
          <div>
            <h2 className="ds-text-xl">3. 실제 화면 — 판정 목록 · 판정 팝업</h2>
            <p className="ds-text-sm ds-muted mt-1">미리보기 목 데이터(변경점 관리). 위 머리줄의 테마·밀도 전환을 따른다. 판정 색은 권장 값으로 바꿔 보여 준다.</p>
          </div>
          <div className="ds-card p-6"><JudgeListSample openKey={openKey ?? firstKey} onOpen={setOpenKey} /></div>
          <JudgmentPopupSample itemKey={openKey ?? firstKey} />
        </section>

        <section id="decide" className="flex flex-col gap-3">
          <h2 className="ds-text-xl">4. 결정 현황 (9절)</h2>
          <div className="ds-card overflow-hidden">
            <table className="ds-table">
              <thead><tr><th>질문</th><th>결정</th><th>상태</th></tr></thead>
              <tbody>
                {DECISIONS.map(([q, d, s]) => (
                  <tr key={q} style={{ cursor: "default" }}>
                    <td className="font-medium">{q}</td>
                    <td style={{ whiteSpace: "normal" }}>{d}</td>
                    <td><span className={`ds-badge ${s === "확정" ? "ds-badge-success" : "ds-badge-warning"}`}>{s}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="ds-text-xs ds-muted">문서 확정(2026-12-06). 7절 2단계(토큰)는 운영 화면에 반영됨. 3단계(기본 부품)는 npm 미러 확인 후 진행.</p>
        </section>
      </main>
    </div>
  );
}

/** 해시 라우터를 쓰므로 #앵커 대신 직접 스크롤한다 */
function jump(e: MouseEvent, id: string) {
  e.preventDefault();
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}
