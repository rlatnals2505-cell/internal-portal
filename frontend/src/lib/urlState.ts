import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";

/** 필터·정렬·열린 팝업을 URL 검색 파라미터로 관리한다 (새로고침·링크 공유 시 그대로 유지). */
export function useUrlState() {
  const [params, setParams] = useSearchParams();
  const get = useCallback((k: string) => params.get(k), [params]);
  const set = useCallback(
    (patch: Record<string, string | null | undefined>, replace = false) => {
      setParams((prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(patch)) {
          if (v == null || v === "") next.delete(k);
          else next.set(k, v);
        }
        return next;
      }, { replace });
    },
    [setParams],
  );
  return { params, get, set };
}

/** YYYY-MM-DD (브라우저 로컬 날짜). toISOString()은 UTC라 KST 00~09시에 하루 전 날짜가 된다. */
export function localDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** 기본 조회 기간: [오늘 - days + 1, 내일) — to는 미포함 경계라 오늘 데이터까지 들어간다. */
export function defaultPeriod(days: number, now: Date = new Date()) {
  const to = new Date(now);
  to.setDate(to.getDate() + 1);
  const from = new Date(to);
  from.setDate(from.getDate() - days);
  return { from: localDate(from), to: localDate(to) };
}
