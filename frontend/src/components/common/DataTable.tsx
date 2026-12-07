// 판정 대상 리스트. 약 100건을 브라우저에서 정렬한다 (가상 스크롤·페이지 나눔 없음).
// TODO: 컬럼 표시·너비를 /api/preferences/{project}/table_columns 에 저장
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  createColumnHelper, flexRender, getCoreRowModel, getSortedRowModel, useReactTable, type SortingState,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, SearchX } from "lucide-react";
import clsx from "clsx";
import type { ColumnSpec, ItemRow, ResultCodeSpec } from "@/lib/types";
import StatusBadge from "@/components/common/StatusBadge";
import { formatDateTime, formatNumber } from "@/lib/format";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState } from "@/components/ui/EmptyState";

interface Props {
  rows: ItemRow[];
  columns: ColumnSpec[];
  resultCodes: ResultCodeSpec[];
  activeKey?: string | null;
  onRowClick: (key: string) => void;
  onOrderChange?: (keys: string[]) => void; // 팝업 ◀ ▶ 순서 = 현재 정렬·필터 순서
  sorting: SortingState;
  onSortingChange: (s: SortingState) => void;
  /** 첫 조회 중: 빈 결과 대신 자리표시 행을 보인다 */
  loading?: boolean;
  /** 빈 결과일 때 보일 동작 (예: 필터 초기화) */
  emptyAction?: ReactNode;
}

const ch = createColumnHelper<ItemRow>();

// 컬럼 머리와 값은 항상 같은 정렬을 쓴다: 숫자 = 오른쪽, 판정 = 가운데, 나머지 = 왼쪽.
// 짧은 값(키·날짜·코드·숫자)은 내용 폭에 맞춰 줄이고(fit), 긴 글자(코멘트 등)가 남은 폭을 쓴다.
type Align = "left" | "right" | "center";
interface ColMeta { align: Align; fit: boolean; mono: boolean }
const ALIGN_CLASS: Record<Align, string> = { left: "text-left", right: "text-right", center: "text-center" };

function colMeta(c: ColumnSpec, wide: boolean): ColMeta {
  if (c.kind === "number") return { align: "right", fit: true, mono: true };
  if (c.kind === "date") return { align: "left", fit: true, mono: true };
  if (c.kind === "status") return { align: "center", fit: true, mono: false };
  // 글자 컬럼: 마지막 글자 컬럼(보통 코멘트·설명)만 넓게, 나머지는 내용 폭
  return { align: "left", fit: !wide, mono: false };
}
const metaOf = (def: { meta?: unknown }) => def.meta as ColMeta;

function fmt(v: unknown, c: ColumnSpec): string {
  if (v == null || v === "") return "";
  if (c.kind === "number" && typeof v === "number") return formatNumber(v, c.digits);
  if (c.kind === "date") return formatDateTime(v); // UTC → 브라우저 시간대(KST)
  return String(v);
}

export default function DataTable({ rows, columns, resultCodes, activeKey, onRowClick, onOrderChange, sorting, onSortingChange, loading, emptyAction }: Props) {
  const defs = useMemo(() => {
    const wide = [...columns].reverse().find((c) => c.kind === "text")?.name;
    return [
      ...columns.map((c) =>
        ch.accessor((r) => r[c.name] as string | number | null, {
          id: c.name,
          header: c.label,
          cell: (info) => fmt(info.getValue(), c),
          meta: colMeta(c, c.name === wide),
        })),
      ch.accessor((r) => r.judgment?.result_code ?? "", {
        id: "_judgment", header: "판정",
        cell: (info) => <StatusBadge code={info.row.original.judgment?.result_code} codes={resultCodes} />,
        meta: { align: "center", fit: true, mono: false } satisfies ColMeta,
      }),
      ch.accessor((r) => r.judgment?.judged_by_name ?? "", {
        id: "_judged_by", header: "판정자",
        meta: { align: "left", fit: true, mono: false } satisfies ColMeta,
      }),
    ];
  }, [columns, resultCodes]);

  const [, force] = useState(0);
  const table = useReactTable({
    data: rows, columns: defs, state: { sorting },
    onSortingChange: (u) => onSortingChange(typeof u === "function" ? u(sorting) : u),
    getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel(),
  });
  const ordered = table.getRowModel().rows;

  // 순서가 실제로 바뀔 때만 알린다 (같은 순서로 부모 상태를 매번 바꾸면 렌더가 반복된다)
  const orderKey = JSON.stringify(ordered.map((r) => r.original.target_key));
  useEffect(() => {
    onOrderChange?.(JSON.parse(orderKey) as string[]);
  }, [orderKey, onOrderChange]);

  // 방금 판정한 행 강조를 잠깐 뒤 해제
  useEffect(() => {
    const t = setTimeout(() => force((n) => n + 1), 2500);
    return () => clearTimeout(t);
  }, [rows]);

  return (
    <div className="surface overflow-auto">
      <table className="data-table">
        <thead className="sticky top-0 z-10">
          {table.getHeaderGroups().map((hg) => (
            <tr key={hg.id}>
              {hg.headers.map((h) => {
                const m = metaOf(h.column.columnDef);
                const sorted = h.column.getIsSorted();
                return (
                  <th key={h.id} onClick={h.column.getToggleSortingHandler()}
                    aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : undefined}
                    className={clsx("cursor-pointer select-none hover:text-foreground", ALIGN_CLASS[m.align], m.fit && "w-px")}>
                    {/* 정렬 화살표는 글자 흐름 밖(절대 위치)에 두어 머리 글자와 값의 시작점이 어긋나지 않게 한다 */}
                    <span className="relative">
                      {flexRender(h.column.columnDef.header, h.getContext())}
                      {sorted && (
                        <span className="absolute top-1/2 left-full ml-1 -translate-y-1/2 text-primary">
                          {sorted === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
                        </span>
                      )}
                    </span>
                  </th>
                );
              })}
            </tr>
          ))}
        </thead>
        <tbody aria-busy={loading || undefined}>
          {loading && Array.from({ length: 8 }, (_, i) => (
            <tr key={`sk${i}`} aria-hidden>
              {defs.map((_, j) => <td key={j}><Skeleton className="h-3" style={{ width: j === 0 ? 72 : `${40 + ((i * 7 + j * 13) % 50)}%` }} /></td>)}
            </tr>
          ))}
          {!loading && ordered.map((r) => {
            const just = Date.now() - ((r.original as { _justJudged?: number })._justJudged ?? 0) < 2500;
            const active = r.original.target_key === activeKey;
            return (
              <tr key={r.id} onClick={() => onRowClick(r.original.target_key)}
                aria-selected={active || undefined}
                className={clsx("cursor-pointer hover:bg-muted",
                  r.original.judgment && !just && "text-muted-foreground",
                  (active || just) && "bg-primary-subtle shadow-[inset_2px_0_0_var(--primary)]")}>
                {r.getVisibleCells().map((c) => {
                  const m = metaOf(c.column.columnDef);
                  return (
                    <td key={c.id} className={clsx(ALIGN_CLASS[m.align], m.mono && "tnum",
                      m.fit ? "w-px whitespace-nowrap" : "min-w-48")}>
                      {flexRender(c.column.columnDef.cell, c.getContext())}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      {!loading && ordered.length === 0 && (
        <EmptyState icon={SearchX} title="조건에 맞는 항목이 없습니다." description="기간·상태·검색어를 바꿔 보세요." action={emptyAction} />
      )}
    </div>
  );
}
