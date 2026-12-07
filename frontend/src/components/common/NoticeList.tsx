// 공지사항 목록 (홈). 제목을 누르면 내용이 펼쳐진다. 고정 공지는 위에, 나머지는 최근 순 (서버 정렬).
import { useState } from "react";
import { ChevronDown, Pin } from "lucide-react";
import clsx from "clsx";
import ErrorState from "@/components/common/ErrorState";
import { formatDateTime } from "@/lib/format";
import { useNotices } from "@/lib/queries";

const SHOW = 4; // 처음 보이는 개수

export default function NoticeList() {
  const list = useNotices();
  const [open, setOpen] = useState<number | null>(null);
  const [all, setAll] = useState(false);
  if (list.isError) return <ErrorState error={list.error} onRetry={() => void list.refetch()} />;
  if (!list.data?.length) return null;
  const rows = all ? list.data : list.data.slice(0, SHOW);
  return (
    <section>
      <h2 className="mb-4 text-xs font-semibold tracking-[0.04em] text-muted-foreground">공지사항</h2>
      <ul className="surface divide-y divide-border">
        {rows.map((n) => {
          const expanded = open === n.id;
          return (
            <li key={n.id}>
              <button className="flex w-full items-center gap-3 px-6 py-4 text-left hover:bg-muted/60"
                aria-expanded={expanded} onClick={() => setOpen(expanded ? null : n.id)}>
                {n.pinned
                  ? <Pin size={14} strokeWidth={1.5} className="shrink-0 text-primary" aria-label="고정" />
                  : <span className="w-3.5 shrink-0" aria-hidden />}
                <span className={clsx("min-w-0 flex-1 truncate", n.pinned && "font-medium")}>{n.title}</span>
                <span className="tnum shrink-0 text-xs text-muted-foreground">{formatDateTime(n.created_at).slice(0, 10)}</span>
                <ChevronDown size={14} className={clsx("shrink-0 text-muted-foreground transition-transform", expanded && "rotate-180")} aria-hidden />
              </button>
              {expanded && (
                <div className="px-6 pb-5 pl-[3.125rem]">
                  <p className="max-w-[72ch] text-sm leading-7 whitespace-pre-wrap">{n.body}</p>
                  <p className="mt-3 text-xs text-muted-foreground">
                    {n.author_name} · {formatDateTime(n.created_at)}{n.updated_at && ` (수정 ${formatDateTime(n.updated_at)})`}
                  </p>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {list.data.length > SHOW && (
        <button className="mt-2 text-sm text-muted-foreground hover:text-foreground" onClick={() => setAll(!all)}>
          {all ? "접기" : `공지 ${list.data.length - SHOW}건 더 보기`}
        </button>
      )}
    </section>
  );
}
