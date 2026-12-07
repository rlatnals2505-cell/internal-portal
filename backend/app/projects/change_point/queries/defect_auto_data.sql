-- 리스트 자동판정: 기간(:from ~ :to) 안 변경점들의 변경 전후 :window_days일 Defect를 한 번에 가져온다.
-- 컬럼은 defect_detail.sql과 같고 pub_no만 더 있다 (팝업과 같은 데이터로 계산해야 결과가 같다).
-- TODO: 실제 Defect 검사 테이블·사전공정 이력 테이블로 교체 (defect_detail.sql과 함께)
SELECT
    c.pub_no,
    d.lot,
    d.wafer,
    d.inspect_step,
    d.defect_class,
    d.inspected_at,
    d.defect_count AS count,
    h.eqp     AS pre_eqp,
    h.rcp     AS pre_rcp,
    h.chamber AS pre_chamber
FROM change_mgmt.change_point c
JOIN defect.wafer_class_count d
  ON d.process = c.affected_process
 AND d.inspected_at >= days_sub(c.change_date, :window_days)
 AND d.inspected_at <  days_add(c.change_date, :window_days)
JOIN fab.process_history h
  ON h.lot = d.lot AND h.wafer = d.wafer AND h.process = c.pre_process
WHERE c.change_date >= :from
  AND c.change_date <  :to
