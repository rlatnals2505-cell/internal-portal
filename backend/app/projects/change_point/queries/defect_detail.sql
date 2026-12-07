-- 팝업 상세: 변경점 1건의 영향공정 Defect 검사 결과 (:from ~ :to = 변경 시점 앞뒤 WINDOW_DAYS일)
-- Wafer × Defect 유형별 개수. 검사했지만 그 유형이 0개인 Wafer도 나와야 평균이 맞다
-- (0개 행이 없는 테이블이면 service가 검사한 Wafer 기준으로 0을 채운다).
-- TODO: 실제 Defect 검사 테이블·사전공정 이력 테이블로 교체
SELECT
    d.lot,
    d.wafer,
    d.inspect_step,   -- Defect 검사 스텝 이름
    d.defect_class,   -- Defect 유형
    d.inspected_at,
    d.defect_count AS count,
    h.eqp     AS pre_eqp,
    h.rcp     AS pre_rcp,
    h.chamber AS pre_chamber
FROM defect.wafer_class_count d
JOIN fab.process_history h
  ON h.lot = d.lot AND h.wafer = d.wafer AND h.process = :pre_process
WHERE d.process = :affected_process
  AND d.inspected_at >= :from
  AND d.inspected_at <  :to
ORDER BY d.inspected_at
