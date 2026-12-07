import clsx from "clsx";
import { VOC_STATUS } from "@/lib/labels";
import type { VocStatus } from "@/lib/types";

/** VOC 상태: 점 + 이름. 처리할 것(접수)만 진하게, 끝난 것은 흐리게. 색은 테마 변수만 쓴다. */
export default function VocStatusBadge({ status }: { status: VocStatus }) {
  return (
    <span className={clsx("inline-flex items-center gap-1.5 whitespace-nowrap",
      status === "open" ? "font-medium text-foreground" : status === "in_progress" ? "text-foreground" : "text-muted-foreground")}>
      <span aria-hidden className={clsx("inline-block size-2 shrink-0 rounded-full",
        status === "open" && "bg-primary",
        status === "in_progress" && "border-2 border-primary",
        status === "done" && "bg-muted-foreground",
        status === "rejected" && "border border-muted-foreground")} />
      {VOC_STATUS[status]}
    </span>
  );
}
