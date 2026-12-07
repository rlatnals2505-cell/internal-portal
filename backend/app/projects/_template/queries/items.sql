-- 판정 대상 리스트 (Lot/Wafer 단위, 약 100행)
-- TODO: 기존 앱의 실제 SQL로 교체
SELECT
    lot, wafer, product, eqp, recipe, yield_pct, fail_die, measured_at
FROM datalake.yield_wafer_summary
WHERE measured_at >= :from
  AND measured_at <  :to
ORDER BY measured_at DESC
