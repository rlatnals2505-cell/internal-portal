# 변경점 관리 프로젝트

담당자: (GitLab 사용자명)
공통 규칙은 저장소 루트의 `CLAUDE.md`를 따른다. 이 폴더와 `frontend/src/projects/change-point/` 밖은 수정하지 않는다.

## 목적

사전공정에서 변경점(장비·RCP·Chamber 변경 등)이 생기면, 메인(영향)공정 계측값이 변경 전후로 문제없는지 확인하고 판정한다.

## 화면

- **판정 단계**(docs/decisions/change-point-yield-stage.md): Inline(Response·Defect, 키 `PUB_NO=…`)과 수율(키 `PUB_NO=…|STAGE=YIELD`)을
  따로 판정하고, 최종 상태는 `service.finalize_rows`가 자동으로 합친다(`yield_stage.final_status` 표)
- **수율 판정 탭**: 수율이 준비된 변경점만(예정일이 지났고 변경 후 Wafer 수집률 80% 이상, 또는 예정일 + 7일). 팝업 = 수율 % + 불량 Bin 비율(많은 5개, 변경 후 늘어난 순). x = 사전공정 통과 시각
- **자동판정 정합성 탭**: 단계(Inline/수율)별 자동판정 × 그 단계 판정 표, 미검·과검, 파라미터별 과검 비율
- **리스트(Inline 판정)**: 변경점 1건 = 1행. '수율'(결과 / 판정 가능 / 대기 · MM-DD (D-n))과 '최종' 컬럼이 있다. 변경점 시스템이 자동으로 쌓는 목록을 조회한다.
  - 컬럼: PUB No, 변경 날짜, 사전공정, 영향공정, 코멘트, 자동판정, Fail 파라미터, 판정, 판정자
  - 필터: 변경 기간(서버 조회, 기본 30일), 영향공정·자동판정(브라우저에서 좁히기), 판정 상태, 검색
- **팝업**: 리스트 행을 누르면 열린다. 그룹 "Response · <영향공정> 계측"(계측 파라미터 줄) 다음 "Defect"
  (합계 + 개수 많은 유형 `DEFECT_TOP`개 + 기타, 단위 ea)
  - (계측 스텝, 계측 파라미터)마다 한 줄: [스캐터 | 박스 | 통계 요약표]. 모든 칸 제목에 파라미터 이름(단위),
    부제목에 계측 스텝 이름(예: PRD1+A0 W ETCH CLN CD - WAFER), 모든 줄을 한 페이지에 쌓아 스크롤하며 추이를 본다 (ChartSpec.row로 묶음)
    - 스캐터: x = 계측 시각, y = 계측값, 변경 시점에 세로 점선("변경")
    - 박스: x = 변경 전 / 변경 후, 범례 기준별 상자를 나란히 (범례는 스캐터에만 표시)
    - 통계 요약표(kind="stats", 브라우저 계산): 범례 값 × 변경 전/후별 N, AVG, STD, MIN, MAX, RANGE,
      p (변경 전 vs 후 Welch t-test 양측, p < 0.05 강조)
  - 범례 기준: 변경 전/후(`phase`, 기본, service가 변경 시점으로 나눔) / 사전공정 장비 / RCP / Chamber
  - 범례 기준 줄과 그룹 제목은 스크롤해도 상단 고정
  - 오른쪽에서 판정: 이상 없음 / 이상 있음 / 재확인 + 코멘트. 그 위에 자동판정 요약
  - 줄마다 자동판정 배지(누르면 검사 값 표), '자동판정 Fail만 보기' 토글(F)

## 데이터

| 쿼리 | 단위 | 행 수 | 설명 |
|---|---|---|---|
| `items.sql` | 변경점 | 기간 내 수십 건 | 리스트 |
| `change_info.sql` | 변경점 1건 | 1 | 팝업을 열 때 변경 시점·공정 확인 |
| `item_detail.sql` | Wafer × 계측 스텝 × 파라미터 | 항목당 수백~수천 | 변경 전후 `WINDOW_DAYS`(14일) 계측값 + 사전공정 이력 |
| `auto_judge_data.sql` | 변경점 × Wafer × 계측 스텝 × 파라미터 | 기간 내 수만 | 리스트 자동판정용. `item_detail.sql`과 같은 컬럼 + pub_no |
| `defect_detail.sql` | Wafer × Defect 유형 | 항목당 수백~수천 | 변경 전후 14일 Defect 개수 + 사전공정 이력. 0개 유형 행이 없어도 service가 0을 채운다 |
| `defect_auto_data.sql` | 변경점 × Wafer × 유형 | 기간 내 수만 | 리스트 자동판정용. `defect_detail.sql` + pub_no |
| `yield_lag.sql` | 사전공정 | 수 개 | 수율 예정일 = 변경 날짜 + 14일 + 지연 일수 |
| `yield_summary.sql` | Wafer × 불량 Bin | 변경점당 수천 | StarRocks에서 Die를 GROUP BY로 줄인다. 배치(`yield_summary`, 매일 05:00)가 변경점별 캐시를 만든다 |
| `spec.sql` | 계측 스텝 × 파라미터 | 수십~수백 | 자동판정 Spec 검사 (LSL·USL, 한쪽만 있어도 됨) |

- 판정 대상 키: `pub_no`
- 계측 항목·단위: `schemas_source.METRO_ITEMS` (영향공정별). 실제 항목으로 교체한다.
- 계측 스텝 이름: `item_detail.sql`의 `metro_step` 컬럼 (가짜 데이터는 `schemas_source.METRO_STEP_NAMES`로 만든다)
- 판정 근거(evidence): 변경 정보 + `"<계측 스텝> / <파라미터>"`별 변경 전후 평균(`shift`)
  + 판정 당시 자동판정(`auto_judgment`: 전체 결과, Fail 줄의 검사 값, 데이터 부족 줄)
- 배치: `yield_summary` (매일 05:00 KST, 최근 120일 변경점 중 예정일이 지난 건의 수율 요약을 캐시에 다시 만든다)

## 확인 필요 (TODO)

- 실제 테이블·컬럼 이름 (`queries/*.sql`)
- 원본 시각의 시간대 (지금은 시간대 없는 값을 UTC로 본다)
- 리스트 '코멘트'가 변경점 시스템의 설명인지, 판정 코멘트인지 (지금은 변경점 시스템 설명)
- 판정 코드와 이름 (지금은 이상 없음 / 이상 있음 / 재확인)
- 변경 전후 비교 기간(14일)과 계측 항목 목록
- Spec 테이블 (`spec.sql`), 일괄 조회 SQL의 StarRocks 함수 (`auto_judge_data.sql`)
- 자동판정 기준값 초기값 확정 (현업)
- Defect 검사 테이블과 유형 이름, Defect Spec(USL) 유무
- 수율: Probe Die 테이블·Bin 정의·불량 Bin 목록, 공정별 지연 일수 표, 기준값(0.5%p·0.2%p), 수집률 기준(80%·+7일)

## 판정 기준 메모: 자동판정

최종판정을 돕는 자동판정. 자세한 규칙과 정한 것은 `docs/decisions/change-point-auto-judgment.md`를 본다.

- **계산 위치:** `autojudge.py`(규칙)와 `stats.py`(Welch t, Brown–Forsythe, Cpk 등. scipy 없이 직접 구현)
- **같은 계산:** 리스트(`list_items`)와 팝업(`item_detail`)이 `service._auto_judge` 하나를 쓴다. 두 화면의 결과가 다르면 버그다
  (테스트 `test_list_and_popup_agree`).
- **비교 대상:** 전체 Wafer, 변경 전/후 14일. 다중 비교 보정은 하지 않는다.
- **판정 규칙:** 평균 이동, 산포 변화, 관리한계 이탈, Spec 중 하나라도 Fail이면 그 파라미터는 Fail이다. 파라미터 하나라도 Fail이면 그 변경점은 Fail이다.
- **기준값:** `config.AUTO_JUDGE_RULES`(초기값), 파라미터별 덮어쓰기는 `config.AUTO_JUDGE_OVERRIDES`
- **Defect:** `config.DEFECT_RULES` = 늘어날 때만 Fail(`direction="up"`), 관리 상한은 Poisson 분포(`count_data`).
  정규 ±3σ로 보면 평균 1개 안팎인 드문 유형이 2~3개만 나와도 자주 넘어서 오탐이 났다(가짜 데이터 40건 중 7건 → 0건)
- **결과 이름:** Pass / Fail / 데이터 부족(전·후 5점 미만) / 수집 중(변경 후 14일이 지나지 않음, Fail이 있으면 Fail로 보임)
- **팝업 표시:** 결과는 `ItemDetail.auto_judgment`(core 스키마)에 담는다. 팝업은 요약·줄별 배지·'Fail만 보기' 토글로 그린다.
- **3단계 스위치:** `config.AUTO_JUDGE_FOCUS = True`면 개인 설정이 없는 사용자는 팝업을 'Fail만 보기'로 연다.
- **정합성 탭:** `frontend/src/projects/change-point/AutoJudgeReview.tsx` ('자동판정 정합성')
