// 화면 표시용 포맷. 서버는 시각을 UTC(ISO 8601, 시간대 포함)로 보내고, 화면은 브라우저 시간대(KST)로 보여 준다.

/** "2026-12-05 09:30" (브라우저 로컬 시각). 해석할 수 없는 값은 그대로 돌려준다. */
export function formatDateTime(v: unknown): string {
  if (v == null || v === "") return "";
  const d = v instanceof Date ? v : new Date(String(v));
  if (Number.isNaN(d.getTime())) return String(v);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 숫자: digits가 있으면 고정 소수점, 없으면 그대로. 숫자가 아니면 빈 문자열. */
export function formatNumber(v: unknown, digits?: number | null): string {
  if (typeof v !== "number" || !Number.isFinite(v)) return "";
  return digits != null ? v.toFixed(digits) : String(v);
}
