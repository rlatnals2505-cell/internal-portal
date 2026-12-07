-- 대시보드 원본: 일자 × 묶음 기준 × 지표 → 값 (long 형식). 결과 컬럼은 schemas_source.DATA 와 같아야 한다.
-- 값은 :이름 으로만 받는다 (문자열 이어 붙이기 금지). :from ~ :to = 기간 필터 (KST 날짜, to는 포함하지 않음)
-- TODO: 기존(임시) 웹의 SQL로 교체. 지표가 컬럼으로 펼쳐져 있으면 UNION ALL 로 long 형식으로 바꾼다
--       (make infer-schema ... --metric-cols 가 예시를 만들어 준다).
SELECT
    date,
    eqp,
    metric,
    value
FROM TODO_schema.TODO_daily_table
WHERE date >= :from
  AND date <  :to
ORDER BY date
