# __Project Name__ 프로젝트

담당자: (GitLab 사용자명)
공통 규칙은 저장소 루트의 `CLAUDE.md`를 따른다. 이 폴더와 `frontend/src/projects/__route__/` 밖은 수정하지 않는다.

## 목적

Wafer 단위로 Die 평가 데이터를 스캐터로 확인하고 PASS / FAIL / HOLD를 판정한다.

## 데이터

| 쿼리 | 단위 | 행 수 | 설명 |
|---|---|---|---|
| `items.sql` | Lot + Wafer | 약 100 | 판정 대상 리스트 |
| `item_detail.sql` | Die | 수백~5,000 | 팝업 그래프 30개가 공유하는 데이터 |
| `source_ready.sql` | 1행 | 1 | 배치 전 원본 적재 확인 |

- 판정 대상 키: `lot`, `wafer`
- 범례 기준: `eqp`, `recipe`, `chamber` (기본 `eqp`)
- 배치: 매일 07:00 `daily_summary`

## 기존 앱에서 옮길 것

TODO: 1주차 분석 결과(`docs/analysis/02-reuse-matrix.md`)에서 이 프로젝트 항목을 옮겨 적는다.

## 판정 기준 메모

TODO: 현업 판정 기준 (어떤 그래프 모양이 FAIL인지 등)
