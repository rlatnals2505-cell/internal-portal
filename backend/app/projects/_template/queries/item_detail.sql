-- 팝업 상세: 한 Wafer의 Die 단위 평가 데이터 (그래프 30개가 같은 행을 공유)
-- TODO: 기존 앱의 실제 SQL로 교체
SELECT
    die_x, die_y, eqp, recipe, chamber, ref_value,
    p01, p02, p03, p04, p05, p06, p07, p08, p09, p10,
    p11, p12, p13, p14, p15, p16, p17, p18, p19, p20,
    p21, p22, p23, p24, p25, p26, p27, p28, p29, p30
FROM datalake.yield_die_param
WHERE lot = :lot
  AND wafer = :wafer
