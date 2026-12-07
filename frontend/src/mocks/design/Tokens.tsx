// 디자인 시스템 v2 시안: 토큰 견본 + 대비 측정 (design-system-v2.md 4절, 5절 1번).
// 값은 design-v2.css 한 곳에만 있다. 여기서는 패널에 적용된 값을 읽어 보여 주고 대비를 잰다.
import { useLayoutEffect, useRef, useState } from "react";
import { RESULT_CODES, rcStyle, SymbolIcon } from "@/mocks/design/parts";

export type Theme = "light" | "dark";

// ---------------------------------------------------------------- 대비 (WCAG 2.x)
function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function luminance([r, g, b]: [number, number, number]) {
  const f = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
/** 두 색의 차이 ΔE (CIE76, Lab). 대비(명도 비)로는 색상 차이를 못 잰다. 20 이상이면 나란히 봐도 다른 색으로 보인다 */
export function deltaE(a: string, b: string): number | null {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  if (!x || !y) return null;
  const lab = (rgb: [number, number, number]) => {
    const [r, g, bl] = rgb.map((c) => {
      const s = c / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const X = f((0.4124 * r + 0.3576 * g + 0.1805 * bl) / 0.95047);
    const Y = f(0.2126 * r + 0.7152 * g + 0.0722 * bl);
    const Z = f((0.0193 * r + 0.1192 * g + 0.9505 * bl) / 1.08883);
    return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
  };
  const [p, q] = [lab(x), lab(y)];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

function Diff({ a, b, min = 20 }: { a: string; b: string; min?: number }) {
  const d = deltaE(a, b);
  if (d == null) return <span className="ds-muted">-</span>;
  return <span className="ds-num" title={`기준 ΔE ${min} 이상`} style={d >= min ? undefined : { color: "var(--danger)", fontWeight: 600 }}>{d >= min ? "✓" : "✕"} ΔE {d.toFixed(0)}</span>;
}

export function contrast(fg: string, bg: string): number | null {
  const a = hexToRgb(fg);
  const b = hexToRgb(bg);
  if (!a || !b) return null;
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

/** 대비 값 + 기준 통과 여부 (색이 아니라 기호로 표시) */
function Ratio({ fg, bg, min }: { fg: string; bg: string; min: number }) {
  const r = contrast(fg, bg);
  if (r == null) return <span className="ds-muted">-</span>;
  const ok = r >= min;
  return (
    <span className="ds-num whitespace-nowrap" title={`기준 ${min}:1`} style={ok ? undefined : { color: "var(--danger)", fontWeight: 600 }}>
      {ok ? "✓" : "✕"} {r.toFixed(1)}:1
    </span>
  );
}

/** 패널(.ds-v2[data-theme])에 적용된 CSS 변수 값을 읽는다 */
function useVars(names: string[]) {
  const ref = useRef<HTMLDivElement>(null);
  const [vals, setVals] = useState<Record<string, string>>({});
  const key = names.join(",");
  useLayoutEffect(() => {
    if (!ref.current) return;
    const cs = getComputedStyle(ref.current);
    setVals(Object.fromEntries(key.split(",").map((n) => [n, cs.getPropertyValue(n).trim()])));
  }, [key]);
  return { ref, vals };
}

const GRAYS = Array.from({ length: 12 }, (_, i) => `--gray-${i + 1}`);
const SEMANTIC: [string, string][] = [
  ["--background", "페이지 바탕"], ["--surface", "카드·표"], ["--surface-raised", "팝오버·다이얼로그"], ["--muted", "표 머리·보조 면"],
  ["--border", "구분선"], ["--border-strong", "입력 테두리"], ["--primary", "주요 버튼·선택·링크"],
];
const TEXT: [string, string, string, number][] = [
  // 토큰, 설명, 바탕 토큰, 기준
  ["--foreground", "본문 / 바탕", "--background", 4.5],
  ["--foreground", "본문 / 카드", "--surface", 4.5],
  ["--muted-foreground", "보조 글자 / 바탕", "--background", 4.5],
  ["--muted-foreground", "보조 글자 / 표 머리", "--muted", 4.5],
  ["--primary", "링크 / 카드", "--surface", 4.5],
  ["--primary-foreground", "주요 버튼 글자", "--primary", 4.5],
  ["--border-strong", "입력 테두리 / 카드 (WCAG 1.4.11 3:1)", "--surface", 3],
];
const STATUS: [string, string][] = [["--info", "안내"], ["--success", "완료"], ["--warning", "경고"], ["--danger", "오류"]];
const RC: [string, string][] = [["--rc-ok", "OK"], ["--rc-ng", "NG"], ["--rc-hold", "HOLD"]];
export const SYMBOLS = ["circle", "square", "diamond", "triangle-up", "triangle-down", "x", "square", "diamond", "triangle-up", "circle", "x", "triangle-down"];
const CHARTS = Array.from({ length: 12 }, (_, i) => `--chart-${i + 1}`);
const ALL = [...GRAYS, ...SEMANTIC.map(([n]) => n), "--foreground", "--muted-foreground", "--primary-foreground",
  ...STATUS.map(([n]) => n), ...RC.map(([n]) => n), ...CHARTS, "--chart-other"];

export function TokenPanel({ theme }: { theme: Theme }) {
  const { ref, vals } = useVars(ALL);
  const v = (n: string) => vals[n] ?? "";
  return (
    <div ref={ref} className="ds-v2 ds-card flex flex-col gap-6 p-5" data-theme={theme}>
      <p className="ds-text-xl">{theme === "light" ? "라이트" : "다크"}</p>

      <div className="flex flex-col gap-2">
        <p className="ds-label">회색 12단계 (화면 코드에서 직접 쓰지 않는다)</p>
        <div className="grid grid-cols-12 gap-1">
          {GRAYS.map((g, i) => (
            <div key={g} className="flex flex-col gap-1">
              <div className="ds-swatch-sm" style={{ background: `var(${g})` }} />
              <span className="ds-mono ds-muted text-center">{i + 1}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <p className="ds-label">의미 토큰 (면·선)</p>
        <div className="grid grid-cols-7 gap-2">
          {SEMANTIC.map(([n, d]) => (
            <div key={n} className="flex flex-col gap-1">
              <div className="ds-swatch" style={{ background: `var(${n})` }} />
              <span className="ds-mono">{n.slice(2)}</span>
              <span className="ds-text-xs ds-muted">{d}</span>
              <span className="ds-mono ds-muted">{v(n)}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <p className="ds-label">글자 대비 (본문·보조 4.5:1 이상)</p>
        <table className="ds-table">
          <tbody>
            {TEXT.map(([fg, d, bg, min]) => (
              <tr key={d} style={{ cursor: "default" }}>
                <td><span style={{ color: `var(${fg})`, background: `var(${bg})` }} className="rounded px-2 py-0.5">가나다 123</span></td>
                <td className="ds-text-xs">{d}</td>
                <td className="ds-num ds-text-xs"><Ratio fg={v(fg)} bg={v(bg)} min={min} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-col gap-2">
        <p className="ds-label">상태 색 (시스템 상태) vs 판정 색 권장 값 (result_codes)</p>
        <table className="ds-table">
          <thead><tr><th>토큰</th><th>견본</th><th className="ds-num">카드 위 대비</th><th className="ds-num">헷갈리기 쉬운 색과 차이</th></tr></thead>
          <tbody>
            {STATUS.map(([n, l]) => (
              <tr key={n} style={{ cursor: "default" }}>
                <td className="ds-mono">{n.slice(2)}</td>
                <td><span className={`ds-badge ds-badge-${n.slice(2)}`}>{l}</span></td>
                <td className="ds-num ds-text-xs"><Ratio fg={v(n)} bg={v("--surface")} min={4.5} /></td>
                <td className="ds-num ds-text-xs ds-muted">-</td>
              </tr>
            ))}
            {RC.map(([n, l]) => (
              <tr key={n} style={{ cursor: "default" }}>
                <td className="ds-mono">{n.slice(2)}</td>
                <td><span className="ds-badge ds-badge-rc" style={rcStyle(`var(${n})`)}><span className="ds-dot" />{l} · {RESULT_CODES.find((r) => r.code === l)?.label}</span></td>
                <td className="ds-num ds-text-xs"><Ratio fg={v(n)} bg={v("--surface")} min={4.5} /></td>
                <td className="ds-num ds-text-xs">
                  {l === "OK" && <span>완료 색과 <Diff a={v(n)} b={v("--success")} /></span>}
                  {l === "NG" && <span>오류 색과 <Diff a={v(n)} b={v("--danger")} /></span>}
                  {l === "HOLD" && <span>경고 색과 <Diff a={v(n)} b={v("--warning")} /></span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-col gap-2">
        <p className="ds-label">차트 12색 + 스캐터 마커 모양 (카드 위 3:1 이상, 빨강·초록 계열 없음)</p>
        <div className="grid grid-cols-6 gap-2">
          {CHARTS.map((c, i) => (
            <div key={c} className="flex items-center gap-2 rounded px-2 py-1.5" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
              <SymbolIcon symbol={SYMBOLS[i]} color={v(c) || `var(${c})`} size={14} />
              <div className="flex flex-col">
                <span className="ds-mono">{i + 1}</span>
                <span className="ds-text-xs"><Ratio fg={v(c)} bg={v("--surface")} min={3} /></span>
              </div>
            </div>
          ))}
          <div className="col-span-2 flex items-center gap-2 rounded px-2 py-1.5" style={{ border: "1px dashed var(--border-strong)" }}>
            <SymbolIcon symbol="circle-open" color={v("--chart-other") || "var(--chart-other)"} size={14} />
            <span className="ds-text-xs ds-muted">기타 (상위 12개 밖)</span>
          </div>
        </div>
        <p className="ds-text-xs ds-muted">비슷한 색 쌍은 모양이 다르다: 1●/8◆, 2■/9▲, 3◆/11✕, 4▲/10●</p>
      </div>
    </div>
  );
}

/** 글자 6단계 (테마 무관이라 한 번만) */
export function TypeScale() {
  const rows: [string, string, string][] = [
    ["ds-text-2xl", "--text-2xl 28/34", "1,284"],
    ["ds-text-xl", "--text-xl 20/28", "변경점 관리"],
    ["ds-text-lg", "--text-lg 16/24", "THK (Å) · 통계 요약"],
    ["ds-text-base", "--text-base 14/20", "본문: 변경 전과 후의 평균 차이가 3σ를 넘습니다."],
    ["ds-text-sm", "--text-sm 13/18", "표 본문, 필터, 버튼"],
    ["ds-text-xs", "--text-xs 12/16", "표 머리, 라벨, 그래프 부제"],
  ];
  return (
    <div className="ds-card divide-y" style={{ borderColor: "var(--border)" }}>
      {rows.map(([cls, label, sample]) => (
        <div key={cls} className="grid grid-cols-[200px_1fr] items-baseline gap-4 px-5 py-3" style={{ borderColor: "var(--border)" }}>
          <span className="ds-mono ds-muted">{label}</span>
          <span className={cls}>{sample}</span>
        </div>
      ))}
    </div>
  );
}
