import { usePopupCharts } from "@/components/common/chartStore";

export default function ColorBySelector({ options, labels = {} }: { options: string[]; labels?: Record<string, string> }) {
  const { colorBy, setColorBy, shapes, setShapes } = usePopupCharts();
  return (
    <div className="flex items-center gap-4">
      <label className="flex items-center gap-2 text-sm">
        <span className="field-label">범례 기준</span>
        <select
          className="field"
          value={colorBy ?? ""}
          onChange={(e) => setColorBy(e.target.value || null)}
        >
          <option value="">없음</option>
          {options.map((o) => (
            <option key={o} value={o}>{labels[o] ?? o}</option>
          ))}
        </select>
      </label>
      {/* 스캐터 점을 범례 값마다 다른 모양으로 (색과 같은 자리). 색이 비슷한 값, 흑백 인쇄·캡처에서도 구분된다 */}
      <label className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
        title="스캐터 점을 범례 값마다 다른 모양으로 그립니다">
        <input type="checkbox" className="size-4 accent-primary" checked={shapes} onChange={(e) => setShapes(e.target.checked)} />
        모양 구분
      </label>
    </div>
  );
}
