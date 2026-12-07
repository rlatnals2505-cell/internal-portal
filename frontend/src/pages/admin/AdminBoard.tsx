// 관리자 화면: 공지사항 관리. (VOC 모아 보기는 상단바 '전체 VOC' → pages/Voc.tsx)
import { useState } from "react";
import { Pencil, Pin, Plus } from "lucide-react";
import clsx from "clsx";
import ErrorState from "@/components/common/ErrorState";
import { formatDateTime } from "@/lib/format";
import { useNoticeActions, useNotices } from "@/lib/queries";
import type { Notice, NoticeIn } from "@/lib/types";
import { EmptyState } from "@/components/ui/EmptyState";

// ---------------------------------------------------------------- 공지사항
export function AdminNotices() {
  const list = useNotices();
  const { remove } = useNoticeActions();
  const [editing, setEditing] = useState<Notice | "new" | null>(null);
  return (
    <div className="flex flex-col gap-6">
      {editing ? (
        <NoticeForm key={editing === "new" ? "new" : editing.id} notice={editing === "new" ? null : editing}
          onDone={() => setEditing(null)} />
      ) : (
        <div>
          <button className="btn btn-primary" onClick={() => setEditing("new")}><Plus size={15} /> 새 공지</button>
        </div>
      )}
      {list.isError && <ErrorState error={list.error} onRetry={() => void list.refetch()} />}
      {remove.isError && <ErrorState error={remove.error} />}
      {list.data?.length === 0 && (
        <div className="surface"><EmptyState title="게시 중인 공지가 없습니다." /></div>
      )}
      {!!list.data?.length && (
        <div className="surface overflow-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th className="center w-px whitespace-nowrap">고정</th><th>제목</th>
                <th className="w-px whitespace-nowrap">작성</th><th className="w-px whitespace-nowrap">게시일</th>
                <th className="w-px" />
              </tr>
            </thead>
            <tbody>
              {list.data.map((n) => (
                <tr key={n.id} className="hover:bg-muted/70">
                  <td className="center">{n.pinned && <Pin size={14} strokeWidth={1.5} className="inline text-primary" aria-label="고정" />}</td>
                  <td className="max-w-0">
                    <p className={clsx("truncate", n.pinned && "font-medium")}>{n.title}</p>
                    <p className="truncate text-xs text-muted-foreground">{n.body.split("\n")[0]}</p>
                  </td>
                  <td className="whitespace-nowrap">{n.author_name}</td>
                  <td className="tnum whitespace-nowrap">
                    {formatDateTime(n.created_at)}
                    {n.updated_at && <span className="block text-xs text-muted-foreground">수정 {formatDateTime(n.updated_at)}</span>}
                  </td>
                  <td className="whitespace-nowrap text-right">
                    <button className="btn btn-sm mr-1" onClick={() => setEditing(n)}><Pencil size={12} /> 수정</button>
                    <button className="btn btn-sm" disabled={remove.isPending}
                      onClick={() => window.confirm(`'${n.title}' 공지를 내릴까요? 홈 화면에서 빠지고 기록은 남습니다.`) && remove.mutate(n.id)}>
                      내리기
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function NoticeForm({ notice, onDone }: { notice: Notice | null; onDone: () => void }) {
  const { create, update } = useNoticeActions();
  const [form, setForm] = useState<NoticeIn>({ title: notice?.title ?? "", body: notice?.body ?? "", pinned: notice?.pinned ?? false });
  const m = notice ? update : create;
  const ready = form.title.trim() && form.body.trim();
  const submit = () => {
    if (!ready) return;
    if (notice) update.mutate({ id: notice.id, body: form }, { onSuccess: onDone });
    else create.mutate(form, { onSuccess: onDone });
  };
  return (
    <form className="surface flex flex-col gap-4 p-6" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <p className="overline">{notice ? "공지 수정" : "새 공지"}</p>
      <label className="flex flex-col gap-1.5">
        <span className="field-label">제목</span>
        <input className="field" value={form.title} maxLength={200} autoFocus
          onChange={(e) => setForm({ ...form, title: e.target.value })} />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="field-label">내용</span>
        <textarea className="field min-h-40 py-2 leading-6" value={form.body} maxLength={10_000}
          onChange={(e) => setForm({ ...form, body: e.target.value })} />
      </label>
      <label className="flex w-fit cursor-pointer items-center gap-2 text-sm">
        <input type="checkbox" className="size-4 accent-primary" checked={form.pinned}
          onChange={(e) => setForm({ ...form, pinned: e.target.checked })} />
        맨 위에 고정 <span className="text-muted-foreground">(점검 안내처럼 꼭 봐야 하는 공지)</span>
      </label>
      {m.isError && <ErrorState error={m.error} />}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn" onClick={onDone}>취소</button>
        <button type="submit" className="btn btn-primary" disabled={!ready || m.isPending}>{notice ? "저장" : "게시"}</button>
      </div>
    </form>
  );
}
