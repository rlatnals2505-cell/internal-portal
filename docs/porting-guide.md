# 기존(임시) 웹 데이터를 대시보드 뼈대에 붙이는 방법

대상: 자동화 관리(AutoA 자동화, AutoB, AutoC)와 지수 관리(지수A, 지수B, 지수C, 지수D, 지수E, 지수F)의 메뉴 담당자.

이 메뉴들은 **대시보드형** 프로젝트다:
- 판정하지 않고 지표를 보여 주기만 한다.
- 판정 코드, 판정 대상 키, 판정 이력, 판정 권한이 없다. 권한은 조회와 담당자 두 가지다.
- 각 메뉴는 독립된 프로젝트 폴더다. 지금은 가짜 데이터로 화면이 동작한다.

| 메뉴 묶음 | 메뉴 | 백엔드 폴더 | 프론트 폴더 |
|---|---|---|---|
| 자동화 관리 | AutoA 자동화 | `backend/app/projects/auto_alpha/` | `frontend/src/projects/auto-alpha/` |
| 자동화 관리 | AutoB | `auto_beta/` | `auto-beta/` |
| 자동화 관리 | AutoC | `auto_gamma/` | `auto-gamma/` |
| 지수 관리 | 지수A | `idx_a/` | `idx-a/` |
| 지수 관리 | 지수B | `idx_b/` | `idx-b/` |
| 지수 관리 | 지수C | `idx_c/` | `idx-c/` |
| 지수 관리 | 지수D | `idx_d/` | `idx-d/` |
| 지수 관리 | 지수E | `idx_e/` | `idx-e/` |
| 지수 관리 | 지수F | `idx_f/` | `idx-f/` |

화면에서는 상단바에 묶음(자동화 관리, 지수 관리)이 하나씩 보이고, 왼쪽에 하위 메뉴가 나온다.
메뉴마다 탭은 대시보드, VOC, 설정(담당자만)이다.

## 화면 구성 (공통 `DashboardPage`)

```
기간 [조회]
KPI 한 줄            지표마다: 최근 일자 값, 전일 대비 ▲▼
지표마다 한 줄        [일자별 추이 (묶음 기준별 선) | 묶음 기준별 기간 합계·평균 (막대)]
요약표               묶음 기준 값 × 지표
```

무엇을 그릴지는 백엔드 `service.build_dashboard`가 정한다. 프론트는 고치지 않아도 된다.

## 뼈대의 구조: 컬럼 정의 한 곳에서 시작

```
schemas_source.py   ← 가장 먼저 고친다: DATA(원본 컬럼), DATE_COLUMN, DIMENSIONS(묶음 기준), METRICS(지표·단위·합계/평균)
queries/data.sql    ← 기존 웹 SQL (long 형식: 일자 × 묶음 기준 × 지표 → 값)
service.py          ← load_data(원본 조회, core가 캐시) / _shape(기존 웹의 pandas 가공) / build_dashboard(화면 구성)
config.py           ← 기간 필터, 갱신 주기(refresh_mode, cache_ttl_sec), 배치(jobs)
fakes.py            ← 고치지 않아도 된다 (schemas_source를 보고 가짜 데이터를 만든다)
tests/test_service.py ← 고치지 않아도 통과해야 한다. 지표 계산 규칙은 테스트를 더한다
```

`schemas_source.py`만 바꾸면 KPI, 그래프, 요약표, 가짜 데이터, 기본 테스트가 같이 바뀐다.

## 순서

### 1. 기존 웹에서 무엇을 옮길지 적는다

메뉴 폴더의 `CLAUDE.md` "기존 웹에서 옮길 것" 표에 화면·기능 단위로 적는다.
표의 칸: 기존 화면 이름, 기존 SQL·코드 위치, 새 위치(data.sql / service / 화면), 상태.

기존 웹 코드를 `legacy/` 아래에 넣었다면 `docs/analysis/legacy-analysis-prompt.md` 지시문으로 분석표를 먼저 만들 수 있다.

### 2. 샘플 CSV로 컬럼 정의 초안 만들기

기존 웹 화면의 표를 CSV(또는 엑셀)로 내려받는다. **사내 PC에만 두고 저장소에 넣지 않는다.**

```bash
# 지표가 컬럼으로 펼쳐진 표 (일자, 설비, 비용, 수량 …)
make infer-schema file=~/Downloads/cost.csv args="--date 일자 --dims 설비 --metric-cols 비용,수량"

# 이미 long 형식인 표 (일자, 설비, 지표, 값)
make infer-schema file=~/Downloads/cpk.csv args="--date 일자 --dims 설비 --metric 지표 --value 값"
```

출력되는 것:
- `DATE_COLUMN`, `DIMENSIONS`, `METRICS`, `DATA`, `LABELS` 초안
  - 일자 컬럼 이름은 `date`가 된다.
  - 한글 묶음 기준 이름은 `dim_1`, `dim_2` …가 되고, 원래 이름은 `LABELS`에 남는다.
- `queries/data.sql`에 붙일 SQL 예시
  - 원래 컬럼 이름을 새 이름으로 바꾸는 `AS`가 들어 있다.
  - 넓은 형식이면 long 형식으로 바꾸는 `UNION ALL`도 들어 있다.

실제 값은 출력하지 않는다:
- 묶음 기준 컬럼의 `choices`는 가짜 데이터용 값(A, B, C …)이다. 실제 값의 개수만 주석으로 남는다.
- 지표 이름은 컬럼 이름이라 그대로 나온다.

`METRICS`의 단위와 묶는 방법은 직접 채운다:
- `"sum"`: 비용, 건수, Loss 수량처럼 더하는 값
- `"mean"`: 비율, 점수처럼 평균 내는 값

### 3. SQL 교체

`queries/data.sql`을 기존 웹 SQL로 바꾼다.

- 결과 컬럼 이름은 `schemas_source.DATA`의 이름과 같아야 한다. 다르면 `AS`로 맞춘다.
- 값은 `:from`, `:to` 파라미터로만 받는다 (기간 필터, KST 날짜, to는 포함하지 않음).
  - 기존 SQL이 f-string이나 `+`로 값을 이어 붙였다면 반드시 바꾼다.
- 원본이 일자보다 잘게(시각 단위) 쌓여 있으면 SQL에서 일자로 묶어 행 수를 줄인다.

### 4. 가공 로직 옮기기

기존 웹의 pandas 처리를 `service.py`로 옮긴다. 복사하지 말고 새 구조에 맞게 다시 쓴다.

- 단위 변환, 계산 지표(예: 비율 = 분자 / 분모): `_shape(df)`
  - 결과는 `metric`, `value` 행으로 만든다.
- KPI·그래프를 바꾸고 싶으면 `build_dashboard`를 고친다. 예:
  - 목표선은 `ChartSpec(..., figure={"layout": {"shapes": [...]}})`
  - 다른 묶음 기준 막대는 `ChartSpec(kind="bar", x=...)`
  - 전주 대비 KPI는 `Kpi(delta=..., delta_label="전주 대비")`
- 그래프 종류: `line`(추이), `bar`(비교), `scatter`, `box`. 데이터는 컬럼 단위(`datasets`)로 보낸다.
- 외부 데이터는 커넥터로만 조회한다. `httpx`/`requests`는 직접 쓰지 않는다.

### 5. 화면 설정

`config.py`에서:
- `filters`: 기간 필터 (`default_days` = 처음 열 때 기간)
- `refresh_mode`:
  - 하루 한 번 집계면 `"daily"`, 배치가 필요하면 `jobs`도 둔다.
  - 수시로 바뀌면 `"realtime"`, 캐시 시간은 `cache_ttl_sec`로 짧게 잡는다.

판정 코드(`result_codes`)와 판정 대상 키(`target_key_fields`)는 두지 않는다. 두면 앱이 시작할 때 오류가 난다.

기본 화면과 아주 다른 화면이 필요하면 다음 순서로 한다:
1. `frontend/src/projects/<메뉴>/Dashboard.tsx`를 고친다. 차트는 `ChartCard`로만 그린다.
2. 탭을 더하려면 관리자에게 요청해 `registry.ts`의 `tabs`에 넣는다.

### 6. 확인

```bash
make lint && make typecheck && make test
cd backend && python ../scripts/export_mock.py   # UI 미리보기 데이터 갱신 (가짜 데이터)
cd frontend && npm run build:mock && npx vite preview --mode mock --outDir dist-mock
```

## 새 메뉴를 더할 때

```bash
make new-project name=idx_oee label=OEE category="지수 관리" kind=dashboard
```

- `_dashboard` 템플릿으로 백엔드·프론트 폴더를 만들고 import 규칙(pyproject.toml)에 등록한다.
- 관리자 MR로 아래 두 가지를 등록한다:
  - `frontend/src/projects/registry.ts`에 한 줄: `dashboardMenu("idx_oee", "OEE", "지수 관리", lazy(...))`
  - `.gitlab/CODEOWNERS`에 담당자 두 줄
- 같은 `category`(= registry의 group)끼리 상단바에 한 묶음으로 나온다.
- 판정이 필요한 메뉴는 `kind`를 빼고 만든다 (판정형 `_template`).
