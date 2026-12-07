-- 변경점 1건 정보 (팝업 열 때: 변경 시점·사전공정·영향공정 확인)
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
WHERE pub_no = :pub_no
