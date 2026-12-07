export default function DataAsOf({ value, realtime }: { value: string | null | undefined; realtime?: boolean }) {
  if (realtime) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
        <span className="size-1.5 rounded-full bg-primary" aria-hidden />실시간
      </span>
    );
  }
  if (!value) return null;
  const d = new Date(value);
  const text = d.toLocaleString("ko-KR", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  return <span className="tnum text-xs text-muted-foreground">데이터 기준 {text}</span>;
}
