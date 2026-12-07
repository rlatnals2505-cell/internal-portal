// 오류 표시: 상태 아이콘 + 글자 (색만으로 알리지 않는다). 면은 오류 색을 옅게.
import { CircleAlert } from "lucide-react";
import { ApiError } from "@/lib/api";

export default function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const e = error instanceof ApiError ? error : null;
  const source = e?.detail?.source ? ` (${String(e.detail.source)})` : "";
  return (
    <div role="alert" className="flex gap-2.5 rounded-md border border-danger/25 bg-danger-subtle px-3 py-2.5 text-sm">
      <CircleAlert size={16} strokeWidth={1.75} className="mt-0.5 shrink-0 text-danger" aria-hidden />
      <div className="min-w-0">
        <p className="font-medium text-foreground">{e?.message ?? "오류가 발생했습니다."}{source}</p>
        {e?.code === "FORBIDDEN" && <p className="mt-0.5 text-muted-foreground">홈 화면에서 권한을 요청할 수 있습니다.</p>}
        {e?.requestId && <p className="tnum mt-0.5 text-xs text-muted-foreground">문의 시 요청 ID: {e.requestId}</p>}
        {onRetry && <button className="btn btn-sm mt-2" onClick={onRetry}>다시 시도</button>}
      </div>
    </div>
  );
}
