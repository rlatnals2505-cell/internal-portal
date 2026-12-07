// 빈 결과 표시: 아이콘 + 한 줄 제목 + 보조 설명(선택) + 동작(선택). 로딩(Skeleton)·오류(ErrorState)와 구분한다.
import type { ReactNode } from "react";
import { Inbox, type LucideIcon } from "lucide-react";
import clsx from "clsx";

export function EmptyState({ title, description, action, icon: Icon = Inbox, className }: {
  title: ReactNode; description?: ReactNode; action?: ReactNode; icon?: LucideIcon; className?: string;
}) {
  return (
    <div className={clsx("flex flex-col items-center gap-2 px-4 py-10 text-center", className)}>
      <Icon size={28} strokeWidth={1.25} className="text-border-strong" aria-hidden />
      <p className="text-sm font-medium text-foreground">{title}</p>
      {description && <p className="max-w-[48ch] text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
