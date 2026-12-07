# __Project Name__ 프로젝트 (대시보드형)

메뉴 위치: __Category__ > __Project Name__
담당자: (GitLab 사용자명)
공통 규칙은 저장소 루트의 `CLAUDE.md`를 따른다. 이 폴더와 `frontend/src/projects/__route__/` 밖은 수정하지 않는다.

## 목적

TODO: 이 메뉴에서 어떤 지표를 누구에게 보여 주는지 한두 줄로.

판정은 없다(정보 제공만). 판정 코드, 판정 대상 키, 판정 이력, 판정 권한이 없고 조회 권한만 있다.

## 지금 상태: 뼈대

화면(KPI → 지표별 [일자별 추이 | 장비별 막대] → 요약표)은 동작하지만 데이터는 가짜(`fakes.py`)다.
기존(임시) 웹의 데이터를 붙이는 순서는 `docs/porting-guide.md`를 따른다. 요약:

1. 기존 웹 화면에서 데이터를 CSV로 내려받는다 (사내 PC에서만, 저장소에 넣지 않는다)
2. `make infer-schema file=샘플.csv args="--date <일자> --dims <장비 등> --metric-cols <지표1>,<지표2>"`
   → `schemas_source.py`의 DATA·DIMENSIONS·METRICS·LABELS 초안과 SQL 예시
3. `queries/data.sql`을 기존 웹 SQL로 교체 (값은 `:이름` 파라미터만, long 형식)
4. 기존 웹의 pandas 가공을 `service.py`의 `_shape`로 옮긴다. 그래프·KPI를 바꾸려면 `build_dashboard`
5. `config.py`의 필터·갱신 주기 수정 → `make test`

## 데이터

| 쿼리 | 단위 | 설명 |
|---|---|---|
| `data.sql` | 일자 × 묶음 기준 × 지표 | 대시보드 원본 (`schemas_source.DATA`) |

- 지표와 묶는 방법(합계/평균): `schemas_source.METRICS`
- 묶음 기준(범례, 요약표 행): `schemas_source.DIMENSIONS`

## 기존 웹에서 옮길 것

| 기존 웹 화면·기능 | 기존 SQL/코드 위치 | 새 위치 | 상태 |
|---|---|---|---|
| TODO | | | |

## 지표 정의 메모

TODO: 지표 계산식, 목표값, 데이터 갱신 시각
