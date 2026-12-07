import clsx from "clsx";

/** 작은 진행 표시 (버튼 안, 짧은 작업). 긴 로딩은 Skeleton을 쓴다. */
export function Spinner({ size = 16, className, label }: { size?: number; className?: string; label?: string }) {
  return (
    <span role={label ? "status" : undefined} aria-label={label} className={clsx("inline-flex", className)}>
      <span aria-hidden className="animate-spin rounded-full border-2 border-border-strong border-t-primary"
        style={{ width: size, height: size }} />
    </span>
  );
}
