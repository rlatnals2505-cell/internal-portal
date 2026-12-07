-- 팝업 상세: 변경점 1건의 영향공정 계측값 (:from ~ :to = 변경 시점 앞뒤 WINDOW_DAYS일, Wafer 단위)
-- 각 Wafer가 사전공정에서 거친 장비·RCP·Chamber를 함께 가져와 범례로 쓴다.
-- TODO: 실제 계측 테이블·사전공정 이력 테이블로 교체
SELECT
    m.lot,
    m.wafer,
    m.metro_step,   -- 계측 스텝 이름 (예: PRD1+A0 W ETCH CLN CD - WAFER)
    m.item,         -- 계측 파라미터 (예: CD)
    m.measured_at,
    m.value,
    h.eqp     AS pre_eqp,
    h.rcp     AS pre_rcp,
    h.chamber AS pre_chamber
FROM metro.wafer_measure m
JOIN fab.process_history h
  ON h.lot = m.lot AND h.wafer = m.wafer AND h.process = :pre_process
WHERE m.process = :affected_process
  AND m.measured_at >= :from
  AND m.measured_at <  :to
ORDER BY m.measured_at
