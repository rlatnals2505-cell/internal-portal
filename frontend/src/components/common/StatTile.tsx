// 숫자 타일 하나로 통일 (design-system-v2.md 6.2절): 판정 현황(SummaryStats), 관리자 KPI, 대시보드 KPI.
// 숫자 크기는 text-2xl 하나. 누를 수 있으면 button(aria-pressed로 선택 표시), 아니면 div.
import type { ReactNode } from "react";
import clsx from "clsx";

export function StatGroup({ label, min = 150, children }: { label: string; min?: number; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="surface grid overflow-hidden"
      style={{ gridTemplateColumns: `repeat(auto-fit, minmax(${min}px, 1fr))` }}>
      {children}
    </div>
  );
}

export function StatTile({ label, value, unit, dot, sub, tone, pressed, onClick }: {
  label: ReactNode; value: ReactNode; unit?: ReactNode;
  /** 라벨 앞 색 점 (판정 색 등) */
  dot?: string | null;
  /** 숫자 아래 한 줄 (변화량, 기준일 등) */
  sub?: ReactNode;
  /** 경고가 필요한 숫자 (예: 배치 실패 > 0) */
  tone?: "danger";
  pressed?: boolean;
  onClick?: () => void;
}) {
  const body = (
    <>
      <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        {dot && <span className="size-1.5 shrink-0 rounded-full" style={{ background: dot }} aria-hidden />}
        {label}
      </span>
      <span className="mt-1 flex items-baseline gap-1">
        <span className={clsx("tnum text-2xl font-normal tracking-[-0.02em]", tone === "danger" && "text-danger")}>{value}</span>
        {unit && <span className="text-sm text-muted-foreground">{unit}</span>}
      </span>
      {sub && <span className="tnum mt-1 block text-xs text-muted-foreground">{sub}</span>}
      {pressed && <span className="absolute inset-x-4 bottom-0 h-0.5 rounded-full bg-primary" aria-hidden />}
    </>
  );
  const cls = "relative block px-4 py-3 text-left [&:not(:first-child)]:border-l [&:not(:first-child)]:border-border";
  return onClick
    ? <button type="button" className={clsx(cls, "hover:bg-muted")} aria-pressed={pressed} onClick={onClick}>{body}</button>
    : <div className={cls}>{body}</div>;
}
