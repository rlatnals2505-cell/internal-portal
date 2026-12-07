-- 배치 전 데이터 준비 확인: 전날 데이터가 적재됐는지
SELECT MAX(measured_at) AS max_ts
FROM datalake.yield_wafer_summary
