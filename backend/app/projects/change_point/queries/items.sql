-- 변경점 리스트 (변경 1건 = 1행). 변경점 시스템이 자동으로 쌓는 테이블을 조회한다.
-- TODO: 실제 테이블·컬럼 이름으로 교체
SELECT
    pub_no,
    change_date,
    pre_process,
    affected_process,
    comment,
    change_eqp,
    change_rcp,
    change_chamber
FROM change_mgmt.change_point
WHERE change_date >= :from
  AND change_date <  :to
ORDER BY change_date DESC
