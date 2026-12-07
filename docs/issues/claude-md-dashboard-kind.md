# [이슈 초안] 루트 CLAUDE.md에 대시보드형 프로젝트 규칙 추가

- 대상: 포털 관리자 (루트 `CLAUDE.md`는 관리자만 수정)
- 관련 변경: 프로젝트 종류 `kind = "judgment" | "dashboard"` 도입 (자동화 관리·지수 관리 9개 메뉴)
- 요청: 아래 "제안 문구"대로 루트 `CLAUDE.md` 1·4·5·6절 수정

## 배경

자동화 관리(AutoA 자동화, AutoB, AutoC)와 지수 관리(지수A, 지수B, 지수C, 지수D, 지수E, 지수F)는
판정 없이 지표만 보여 주는 대시보드로 운영하기로 했다. 그래서 core에 프로젝트 종류를 추가했다.

| | 판정형 `judgment` (기본) | 대시보드형 `dashboard` |
|---|---|---|
| 예 | 변경점 관리 | 자동화 관리, 지수 관리 하위 9개 메뉴 |
| service.py 함수 | `list_items`, `item_detail`, `judgment_evidence` | `load_data`, `build_dashboard` |
| config.py | `target_key_fields`, `columns`, `result_codes` 필수 | 셋 다 두지 않는다 (두면 시작 시 오류) |
| SQL | `queries/*.sql` | `queries/data.sql` (일자 × 묶음 기준 × 지표 → 값) |
| API | `/items`, `/items/detail`, `/judgments`, `/judgments/history` | `/dashboard` (반대쪽 API는 404) |
| 화면 | 판정 대상, 판정 이력, VOC, 설정 | 대시보드, VOC, 설정 |
| 역할 | viewer, judge, manager | viewer, manager (judge 없음) |
| 템플릿 | `make new-project name=…` (`_template`) | `make new-project name=… kind=dashboard` (`_dashboard`) |

## 문제

지금 루트 `CLAUDE.md`는 모든 프로젝트가 판정형이라고 전제한다. 그대로 두면 대시보드 메뉴 담당자(또는 Claude)가
판정 함수·판정 코드를 만들거나, 적용할 수 없는 규칙을 지키려고 할 수 있다.

| 절 | 현재 문구 | 맞지 않는 점 |
|---|---|---|
| 1 | "평가 데이터를 조회하고 항목별로 판정하는 사내 웹 포털" | 판정 없는 대시보드 메뉴가 있다 |
| 4 | 판정 저장(`save_judgment`)·target_key 규칙 | 판정형에만 해당한다는 말이 없다 |
| 5 | "판정 색은 프로젝트 meta의 `result_codes[].color`에서만" | 대시보드형은 `result_codes`가 없다 |
| 6 | 2단계 "`service.py`의 `list_items`, `item_detail`, `judgment_evidence` 구현" | 대시보드형은 `load_data`, `build_dashboard` |

## 제안 문구

### 1절 앱 개요 — 첫 줄 교체

```diff
- - 반도체 평가 데이터를 조회하고 항목별로 판정하는 사내 웹 포털. 사용자 약 70명, 회사 SSO 로그인.
+ - 반도체 평가 데이터를 조회하고 항목별로 판정하는 사내 웹 포털. 사용자 약 70명, 회사 SSO 로그인.
+ - 프로젝트는 두 종류다 (`config.py`의 `kind`).
+   - 판정형(`judgment`, 기본): 리스트 → 팝업 → 판정, 판정 이력. 예: 변경점 관리
+   - 대시보드형(`dashboard`): 판정 없이 지표만 보여 준다 (KPI, 추이, 묶음별 비교, 요약표). 예: 자동화 관리, 지수 관리
```

### 4절 백엔드 규칙 — 판정 규칙 두 줄 앞에 범위 표시, 대시보드 규칙 추가

```diff
- - 판정 저장은 `app.core.judgment.save_judgment()`로만 한다. 판정 테이블에 직접 쓰지 않는다.
- - target_key는 `app.core.target_key.make_target_key()`로만 만든다.
+ - (판정형) 판정 저장은 `app.core.judgment.save_judgment()`로만 한다. 판정 테이블에 직접 쓰지 않는다.
+ - (판정형) target_key는 `app.core.target_key.make_target_key()`로만 만든다.
+ - (대시보드형) `result_codes`, `target_key_fields`, 판정 함수를 두지 않는다. 판정 권한(judge)도 쓰지 않는다.
+ - (대시보드형) 원본 조회는 `load_data`(core가 캐시), 화면 구성은 `build_dashboard`에서 한다.
+   응답은 `app.core.schemas.Dashboard`(KPI, ChartSpec, 컬럼 단위 datasets, 요약표)로 보낸다.
```

### 5절 프론트엔드 규칙 — 판정 색 규칙 범위 표시

```diff
- - 판정 색은 프로젝트 meta의 `result_codes[].color`에서만 가져온다. 범례 팔레트에는 빨강·초록 계열을 쓰지 않는다.
+ - (판정형) 판정 색은 프로젝트 meta의 `result_codes[].color`에서만 가져온다.
+ - 범례 팔레트에는 빨강·초록 계열을 쓰지 않는다.
+   대시보드 KPI의 증감도 색이 아니라 ▲▼ 기호로 표시한다 (지표마다 오르는 게 좋은지 나쁜지가 다르다).
+ - 대시보드형 화면은 공통 `pages/DashboardPage.tsx`를 쓴다. 다른 구성이 필요하면 프로젝트 폴더의 `Dashboard.tsx`에서 한다.
```

### 6절 새 프로젝트 추가 — 종류별 명령과 2단계 교체

````diff
  ```bash
- make new-project name=spc_monitor
+ make new-project name=spc_monitor                                          # 판정형
+ make new-project name=idx_oee label=OEE category="지수 관리" kind=dashboard  # 대시보드형
  ```

- 1. `backend/app/projects/<name>/config.py`, `schemas_source.py`, `queries/*.sql` 작성
- 2. `service.py`의 `list_items`, `item_detail`, `judgment_evidence` 구현
+ 1. `backend/app/projects/<name>/config.py`, `schemas_source.py`, `queries/*.sql` 작성
+ 2. `service.py` 구현
+    - 판정형: `list_items`, `item_detail`, `judgment_evidence`
+    - 대시보드형: `load_data`, `build_dashboard` (기존 웹 데이터를 붙이는 순서는 `docs/porting-guide.md`)
  3. `fakes.py`로 가짜 데이터 생성 (실제 데이터는 저장소에 넣지 않는다)
- 4. `frontend/src/projects/<name>/` 탭 화면 구성 후 `frontend/src/projects/registry.ts`에 등록 요청
+ 4. `frontend/src/projects/<name>/` 탭 화면 구성 후 `frontend/src/projects/registry.ts`에 등록 요청
+    (대시보드형은 `dashboardMenu(code, 이름, 메뉴 묶음, 화면)` 한 줄)
  5. `tests/` 작성 → `make test` 통과 → MR
````

## 바꾸지 않는 것

- 2절 작업 범위, 3절 폐쇄망, 7절 확인 명령, 8절 문서 규칙은 두 종류에 똑같이 적용되므로 그대로 둔다.
- 모든 API의 권한 의존성 규칙(4절)도 그대로다. 대시보드 API는 `require_project_role("viewer")`를 쓴다.

## 완료 조건

- [ ] 루트 `CLAUDE.md` 1·4·5·6절 수정 (관리자)
- [ ] 수정 후 대시보드 메뉴 폴더 하나(예: `idx_f`)에서 Claude에게 "데이터 붙이기"를 시켜, 판정 함수나 판정 코드를 만들지 않는지 확인
