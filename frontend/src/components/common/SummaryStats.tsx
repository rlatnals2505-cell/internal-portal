// 판정 현황 KPI 한 줄. 숫자를 누르면 그 상태로 리스트를 좁힌다 (URL의 status).
import type { ItemsResponse, ResultCodeSpec } from "@/lib/types";
import { useUrlState } from "@/lib/urlState";
import { useIsDark } from "@/lib/theme";
import { StatGroup, StatTile } from "@/components/common/StatTile";

export default function SummaryStats({ summary, codes }: { summary: ItemsResponse["summary"]; codes: ResultCodeSpec[] }) {
  const { get, set } = useUrlState();
  const status = get("status") ?? "unjudged";
  const dark = useIsDark();
  const items = [
    { key: "all", label: "전체", value: summary.total, color: null },
    { key: "unjudged", label: "미판정", value: summary.unjudged, color: null },
    ...codes.map((c) => ({ key: c.code, label: c.label, value: summary.by_code[c.code] ?? 0, color: dark ? c.color_dark : c.color })),
  ];
  return (
    <StatGroup label="판정 현황" min={140}>
      {items.map((it) => (
        <StatTile key={it.key} label={it.label} value={it.value.toLocaleString()} dot={it.color}
          pressed={status === it.key} onClick={() => set({ status: it.key }, true)} />
      ))}
    </StatGroup>
  );
}
