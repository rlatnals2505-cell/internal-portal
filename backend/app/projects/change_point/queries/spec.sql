-- 자동판정 Spec 검사: 계측 스텝 × 파라미터별 Spec (LSL·USL 중 하나만 있어도 된다). 작은 기준 테이블이라 전부 가져온다.
-- TODO: 실제 Spec 테이블·컬럼 이름으로 교체
SELECT
    metro_step,
    item,
    lsl,
    usl,
    target
FROM metro.spec_limit
WHERE is_active = 1
