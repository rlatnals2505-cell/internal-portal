import type { ReactNode } from "react";

/** 화면 머리: 작은 라벨(오버라인) → 큰 제목 → 한 줄 설명, 오른쪽에 보조 정보·동작 */
export default function PageHeader({ overline, title, description, aside }: {
  overline?: ReactNode; title: ReactNode; description?: ReactNode; aside?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {overline && <p className="overline mb-2">{overline}</p>}
        <h1 className="page-title">{title}</h1>
        {description && <p className="mt-2 max-w-[64ch] text-sm text-muted-foreground">{description}</p>}
      </div>
      {aside && <div className="flex items-center gap-2 text-sm text-muted-foreground">{aside}</div>}
    </header>
  );
}
