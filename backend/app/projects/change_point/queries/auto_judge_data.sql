-- 리스트 자동판정: 기간(:from ~ :to) 안 변경점들의 변경 전후 :window_days일 영향공정 계측값을 한 번에 가져온다.
-- 컬럼은 item_detail.sql과 같고 pub_no만 더 있다 (팝업과 같은 데이터로 계산해야 결과가 같다).
-- TODO: 실제 계측 테이블·사전공정 이력 테이블로 교체 (item_detail.sql과 함께)
SELECT
    c.pub_no,
    m.lot,
    m.wafer,
    m.metro_step,
    m.item,
    m.measured_at,
    m.value,
    h.eqp     AS pre_eqp,
    h.rcp     AS pre_rcp,
    h.chamber AS pre_chamber
FROM change_mgmt.change_point c
JOIN metro.wafer_measure m
  ON m.process = c.affected_process
 AND m.measured_at >= days_sub(c.change_date, :window_days)
 AND m.measured_at <  days_add(c.change_date, :window_days)
JOIN fab.process_history h
  ON h.lot = m.lot AND h.wafer = m.wafer AND h.process = c.pre_process
WHERE c.change_date >= :from
  AND c.change_date <  :to
