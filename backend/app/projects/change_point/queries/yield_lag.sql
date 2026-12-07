-- 사전공정별 수율(Probe)까지 걸리는 일수. 수율 예정일 = 변경 날짜 + WINDOW_DAYS(변경 후 비교 기간) + lag_days
-- TODO: 실제 공정별 지연 일수 표로 교체
SELECT process, lag_days
FROM fab.process_yield_lag
