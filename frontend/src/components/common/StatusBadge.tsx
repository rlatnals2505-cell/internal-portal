import type { ResultCodeSpec } from "@/lib/types";
import { useIsDark } from "@/lib/theme";

/** 판정 표시: 색 점 + 이름. 판정 색은 프로젝트 meta의 result_codes에서만 가져온다.
 *  색만으로 구분하지 않도록 이름을 항상 함께 쓴다. */
export default function StatusBadge({ code, codes }: { code: string | null | undefined; codes: ResultCodeSpec[] }) {
  const dark = useIsDark();
  if (!code) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
        <span className="size-1.5 rounded-full border border-muted-foreground" aria-hidden />
        미판정
      </span>
    );
  }
  const rc = codes.find((c) => c.code === code);
  const color = (dark ? rc?.color_dark : rc?.color) ?? "var(--muted-foreground)";
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color }}>
      <span className="size-1.5 rounded-full" style={{ background: color }} aria-hidden />
      {rc?.label ?? code}
    </span>
  );
}
