-- 수율 요약: 변경점 1건. :from ~ :to(변경 시점 앞뒤 WINDOW_DAYS일)에 사전공정(:pre_process)을 통과한 Wafer의
-- Probe 결과를 Wafer × 불량 Bin으로 줄여서 가져온다. Die 원본은 크므로 반드시 여기서 GROUP BY 한다.
-- 수율이 아직 안 나온 Wafer는 total_die·good_die·bin이 NULL인 행 1개로 온다 (수율 수집률 계산에 쓴다).
-- TODO: 실제 Probe Die 테이블·Bin 정의·사전공정 이력 테이블로 교체
WITH passed AS (
    SELECT lot, wafer, MIN(track_out_at) AS passed_at, ANY_VALUE(eqp) AS pre_eqp,
           ANY_VALUE(rcp) AS pre_rcp, ANY_VALUE(chamber) AS pre_chamber
    FROM fab.process_history
    WHERE process = :pre_process AND track_out_at >= :from AND track_out_at < :to
    GROUP BY lot, wafer
), die AS (
    SELECT d.lot, d.wafer, COUNT(*) AS total_die, SUM(CASE WHEN d.is_pass THEN 1 ELSE 0 END) AS good_die
    FROM probe.die_result d
    JOIN passed p ON p.lot = d.lot AND p.wafer = d.wafer
    GROUP BY d.lot, d.wafer
), bins AS (
    SELECT d.lot, d.wafer, d.bin_name AS bin, COUNT(*) AS bin_count
    FROM probe.die_result d
    JOIN passed p ON p.lot = d.lot AND p.wafer = d.wafer
    WHERE NOT d.is_pass
    GROUP BY d.lot, d.wafer, d.bin_name
)
SELECT p.lot, p.wafer, p.passed_at, p.pre_eqp, p.pre_rcp, p.pre_chamber,
       die.total_die, die.good_die, bins.bin, bins.bin_count
FROM passed p
LEFT JOIN die ON die.lot = p.lot AND die.wafer = p.wafer  -- 수율 없는 Wafer도 남긴다 (수집률 계산)
LEFT JOIN bins ON bins.lot = p.lot AND bins.wafer = p.wafer
