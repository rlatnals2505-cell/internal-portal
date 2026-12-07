// 뱃지: 상태 색 면(옅게) + 같은 색 글자. 색만으로 구분하지 않도록 글자를 항상 함께 쓴다.
// 판정 결과는 이 부품이 아니라 StatusBadge(프로젝트 result_codes 색)를 쓴다.
import type { ReactNode } from "react";
import clsx from "clsx";

export type BadgeTone = "neutral" | "info" | "success" | "warning" | "danger";

const TONE: Record<BadgeTone, string> = {
  neutral: "bg-muted text-muted-foreground",
  info: "bg-info-subtle text-info",
  success: "bg-success-subtle text-success",
  warning: "bg-warning-subtle text-warning",
  danger: "bg-danger-subtle text-danger",
};

export function Badge({ tone = "neutral", children, className }: { tone?: BadgeTone; children: ReactNode; className?: string }) {
  return (
    <span className={clsx("inline-flex h-[22px] items-center gap-1.5 rounded-full px-2 text-xs font-semibold whitespace-nowrap",
      TONE[tone], className)}>
      {children}
    </span>
  );
}
