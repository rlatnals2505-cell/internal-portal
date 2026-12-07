// '엑셀' 버튼: 화면에 보이는 목록(서버 필터·상태·좁히기·검색·정렬·컬럼)을 서버에서 .xlsx로 만들어 받는다.
// 권한 확인과 다운로드 기록은 서버가 한다 (docs/decisions/excel-export-decision.md).
import { useMutation } from "@tanstack/react-query";
import { Download, LoaderCircle } from "lucide-react";
import { ApiError, apiDownload } from "@/lib/api";

export default function ExportButton({ path, params, disabled }: {
  /** 예: /api/projects/change_point/items/export */
  path: string;
  /** 비어 있는 값은 보내지 않는다 */
  params: Record<string, string | null | undefined>;
  disabled?: boolean;
}) {
  const dl = useMutation({
    mutationFn: () => {
      const qs = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1])).toString();
      return apiDownload(qs ? `${path}?${qs}` : path, "export.xlsx");
    },
  });
  const message = dl.error instanceof ApiError ? dl.error.message : "파일을 만들지 못했습니다. 잠시 후 다시 시도해 주세요.";

  return (
    <span className="flex items-center gap-3">
      {dl.isError && <span role="alert" className="text-sm text-danger">{message}</span>}
      <button className="btn" onClick={() => dl.mutate()} disabled={disabled || dl.isPending} aria-busy={dl.isPending}
        title="지금 보이는 목록을 엑셀 파일로 받습니다">
        {dl.isPending
          ? <LoaderCircle size={15} strokeWidth={1.5} className="animate-spin" aria-hidden />
          : <Download size={15} strokeWidth={1.5} aria-hidden />}
        {dl.isPending ? "만드는 중…" : "엑셀"}
      </button>
    </span>
  );
}
