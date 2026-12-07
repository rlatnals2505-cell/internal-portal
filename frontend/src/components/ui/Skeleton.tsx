// 불러오는 중 자리표시. "불러오는 중…" 문구 대신 쓴다 (design-system-v2.md 6.1절, Radix 불필요).
import type { CSSProperties } from "react";
import clsx from "clsx";

export function Skeleton({ className, style }: { className?: string; style?: CSSProperties }) {
  return <span aria-hidden className={clsx("block animate-pulse rounded-sm bg-muted", className)} style={style} />;
}

/** 페이지 전체를 불러오는 동안: 제목 자리 + 블록 몇 개 */
export function PageSkeleton({ blocks = 2 }: { blocks?: number }) {
  return (
    <div role="status" aria-label="불러오는 중" className="flex flex-col" style={{ gap: "var(--section-gap)" }}>
      <div className="flex flex-col gap-2">
        <Skeleton className="h-3 w-20" />
        <Skeleton className="h-6 w-56" />
      </div>
      {Array.from({ length: blocks }, (_, i) => <Skeleton key={i} className={i === 0 ? "h-20" : "h-64"} />)}
    </div>
  );
}
