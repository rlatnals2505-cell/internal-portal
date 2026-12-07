# 판정 목록 엑셀 다운로드 (설계 확정, 판정 대상 구현 완료)

- 상태: **구현 완료**. 판정 대상(2026-12-06)과 판정 이력(2026-12-07) 내보내기 모두 6절.
- 관련 문서: `popup-charts-decision.md` 8절(엑셀 다운로드 필요 여부, 이 문서로 확정), `design-system-v2.md` 9절 질문 6

## 1. 범위

| 화면 | 내려받는 내용 |
|---|---|
| 판정 대상 (JudgePage) | 지금 화면에 보이는 목록 그대로: 서버 필터(기간·상태·프로젝트 필터), 검색어, 정렬, 표시 중인 컬럼을 모두 적용한 행 |
| 판정 이력 (JudgmentHistory) | 같은 방식. 이력 화면의 필터와 정렬을 적용한 행 |

대시보드형 프로젝트의 요약표와 팝업 안 그래프 데이터는 1차 범위에서 뺀다.

## 2. 방식: 백엔드에서 파일을 만든다

| | 백엔드 생성 (채택) | 브라우저 생성 |
|---|---|---|
| 권한 확인 | 다운로드 요청마다 `require_project_role("viewer")`로 확인 | 화면에 이미 받은 데이터라 따로 확인하지 않음 |
| 다운로드 기록 | 파일을 만드는 같은 요청에서 `AuditLog`에 남김. 건너뛸 수 없음 | 기록 API를 따로 불러야 하고, 부르지 않아도 다운로드가 됨 |
| 프론트 용량 | 늘지 않음 | 엑셀 라이브러리(약 1MB)를 추가해야 함 |
| 화면과 결과 일치 | 검색어·정렬·컬럼을 요청 값으로 넘겨 서버에서 같은 규칙으로 적용해야 함 | 화면의 행을 그대로 씀 |

반도체 평가 데이터가 회사 밖으로 나가는 가장 쉬운 경로가 엑셀 파일이다. 그래서 권한 확인과 다운로드 기록을 빠뜨릴 수 없는 백엔드 생성 방식을 쓴다. 화면과 결과가 어긋날 위험은 4절의 테스트로 막는다.

필요한 패키지: 백엔드 `openpyxl`(pandas의 엑셀 쓰기에도 필요). **사내 PyPI 미러에 있는지 먼저 확인한다.** 현재 `backend/pyproject.toml`에는 pandas만 있다.

## 3. 설계

### 3.1 API (core)

- `GET /api/projects/{code}/items/export` (판정 대상), `GET /api/projects/{code}/history/export` (판정 이력)
- 권한: `Depends(require_project_role("viewer"))`
- 요청 값: 목록 조회 API와 같은 서버 필터 + `q`(검색어), `sort`, `order`, `columns`(표시 중인 컬럼 목록)
  - `sort`와 `columns`는 프로젝트 meta에 있는 컬럼 이름만 받는다(허용 목록). 목록에 없으면 `AppError`로 거절한다.
  - 행을 가져오는 일은 기존 목록 조회 경로(`service.list_items` 등)를 그대로 쓴다. SQL을 새로 만들지 않는다.
- 응답: `.xlsx` 파일. 파일 이름에 한글이 들어가므로 `Content-Disposition`에 `filename*=UTF-8''…` 형식을 쓴다.
- 상한: 한 번에 10,000행. 넘으면 `AppError`로 "조건을 좁혀 주세요"를 돌려준다.
- 기록: `AuditLog(action="export_items" 또는 "export_history", target={"project": code}, detail={적용 필터, 행 수})`. 관리자 화면의 감사 로그 필터에서 이 두 동작을 고를 수 있게 한다.
- 이 API는 JSON이 아니라 파일을 돌려주므로 "모든 API는 Pydantic 응답 모델" 규칙의 예외다. `tests/test_permissions.py`가 권한 선언은 똑같이 검사한다.

### 3.2 파일 내용

- 시트 1 `목록`
  - 머리글: 화면의 컬럼 제목(meta의 label)과 순서 그대로
  - 숫자는 문자가 아닌 숫자 셀로 넣고, 화면과 같은 소수 자릿수 서식을 준다.
  - 판정 결과는 색이 아니라 글자(OK/NG 등 result_code의 label)로 넣는다.
  - 시각은 한국 시간(KST)으로 바꿔 넣고 머리글에 "(KST)"를 붙인다. DB와 API는 UTC 그대로다.
  - 머리글 굵게, 첫 줄 고정, 자동 필터, 컬럼 너비 자동 맞춤
- 시트 2 `조건`: 프로젝트 이름, 적용한 필터·검색어·정렬, 행 수, 내려받은 사람(이름·사번), 내려받은 시각
- 파일 이름: `{프로젝트 이름}_{판정대상|판정이력}_{YYYYMMDD_HHmm}.xlsx`
- **수식 주입 방지**: `=`, `+`, `-`, `@`, 탭, 줄바꿈으로 시작하는 문자열 셀은 앞에 `'`를 붙여 글자로 저장한다. 코멘트처럼 사용자가 쓴 글이 엑셀에서 수식으로 실행되는 것을 막는다. 숫자 셀은 해당하지 않는다.

### 3.3 화면 (core)

- DataTable 위 도구 줄 오른쪽에 "엑셀" 버튼(lucide `Download` 아이콘 + 글자). 판정 대상과 판정 이력 화면에 둔다.
- 버튼은 URL 검색 파라미터에 있는 현재 필터·검색·정렬과 표시 컬럼을 그대로 요청 값으로 보낸다.
- 받는 동안 버튼에 진행 표시를 하고 다시 누를 수 없게 한다. 실패하면 Toast로 알린다(디자인 시스템 v2 부품).
- 파일 받기는 `lib/api.ts`에 파일용 함수(예: `apiDownload()`)를 추가해 처리한다. 지금 `api()`는 JSON만 다룬다. 화면에서는 TanStack Query의 `useMutation`으로 부른다.

### 3.4 프로젝트 담당자가 할 일

없음. 모든 프로젝트가 공통 JudgePage·JudgmentHistory를 쓰므로 core 구현만으로 전체에 적용된다. 내보내면 안 되는 컬럼이 있는 프로젝트는 meta 컬럼 정의에 `exportable: false`를 둘 수 있게 한다(기본값 true).

## 4. 검증

- 권한: viewer 미만 사용자의 요청은 거절, viewer는 허용(`tests/test_permissions.py` 포함).
- 화면과 결과 일치: 같은 필터·검색어·정렬로 목록 API와 export API를 불러 행 순서와 값이 같은지 테스트.
- 허용 목록: meta에 없는 `sort`나 `columns` 값은 거절.
- 수식 주입: `=1+1`, `@SUM(A1)`, `-2` 같은 코멘트가 글자로 저장되는지, 숫자 컬럼의 음수는 숫자로 남는지.
- 시간대: UTC 값이 KST로 바뀌어 들어가는지.
- 상한: 10,001행 요청이 거절되는지.
- 감사 로그: 다운로드 1회에 기록 1건, 필터와 행 수가 들어가는지.
- 목 모드: 미리보기 데이터로 버튼을 눌러 파일이 열리고 한글 파일 이름이 깨지지 않는지.

## 5. 결정 기록

- 2026-12-06: 판정 대상·판정 이력 목록의 엑셀 다운로드를 추가하기로 확정(관리자). 방식은 백엔드 생성.
- 2026-12-06: 사내 PyPI 미러에 `openpyxl` 있음 확인. `backend/pyproject.toml`에 추가.
- 2026-12-06: 판정 대상 내보내기 구현(6절).
- 2026-12-07: 판정 이력 목록 API와 이력 내보내기 구현(6절). 날짜 경계는 KST로 정함(사용자 확정).

## 6. 구현 현황

| 항목 | 위치 | 상태 |
|---|---|---|
| 판정 대상 API `GET /api/projects/{code}/items/export` | `backend/app/core/api.py` (`export_items`), 목록 API와 행 조회 `_item_rows` 공유 | 완료 |
| 좁히기·검색·정렬·허용 목록·파일 만들기 | `backend/app/core/export.py` (DB를 모르는 순수 함수) | 완료 |
| 검증(4절) | `backend/tests/test_export.py`: 허용 목록, 화면과 같은 좁히기·정렬, 수식 주입, KST, 10,000/10,001행, 감사 로그 1건, viewer 권한 | 완료 |
| 컬럼 `exportable: false` | `ColumnSpec.exportable` (기본 true) | 완료 |
| 화면 '엑셀' 버튼 | `frontend/src/components/common/ExportButton.tsx`, JudgePage 표 위 도구 줄 | 완료 |
| 파일 받기 함수 | `frontend/src/lib/api.ts` `apiDownload()`, `dispositionFileName()` | 완료 |
| 관리자 감사 로그 필터 | `AdminPage.tsx` 동작 목록에 `export_items`, `export_history` | 완료 |
| 미리보기(목 모드) | `src/mocks/exportItems.ts`, `src/mocks/xlsx.ts` (압축 없는 최소 xlsx 작성기, 운영 빌드 미포함) | 완료 |
| 판정 이력 목록 API `GET /api/projects/{code}/judgments` | `api.judgment_log` → `PgJudgmentRepo.log` (최신순 500건) | 완료 |
| 판정 이력 내보내기 `GET /api/projects/{code}/history/export` | `api.export_history`, `export.build_history_workbook`. 화면과 같은 조건, 10,000행까지 | 완료 |
| 이력 화면 '엑셀' 버튼·단계 필터·단계 컬럼 | `pages/JudgmentHistory.tsx`. 단계 판정은 registry `tab.stage` 탭에서 연다 | 완료 |
| 검증 | `backend/tests/test_history_log.py`: KST 경계, 단계·결과·판정자·대상 필터, 잘못된 조건 422, 엑셀 셀·수식 주입·감사 로그, 10,000/10,001행, viewer 권한 | 완료 |

구현하며 정한 세부 사항:
- 실패 알림: v2 Toast가 아직 확정 전이라 버튼 왼쪽에 빨간 글자 한 줄로 알린다. v2 부품이 들어오면 Toast로 바꾼다.
- `columns`: 화면에 컬럼 숨기기가 아직 없어 보내지 않는다(서버 기본값 = 화면 순서, `exportable: false` 제외). 숨기기가 생기면 표시 중인 컬럼을 보낸다.
- 정렬: 빈 값은 방향과 관계없이 맨 뒤, 같은 값은 원래 순서 유지, 글자는 R2 < R10 순서.
- 10,000행을 넘어 거절된 요청은 파일이 나가지 않았으므로 감사 로그를 남기지 않는다.
- 판정 이력
  - 날짜 조건 `from`·`to`는 KST 날짜다. `to`는 그 날 0시 전까지이고(화면 기본값 to = 내일), 판정 대상 목록과 같다.
  - 화면 목록은 최신 500건까지, 엑셀은 같은 조건으로 10,000건까지 받는다.
  - 판정 단계가 있는 프로젝트는 '단계' 필터와 컬럼이 생긴다. `stage=main`은 다른 단계 키가 아닌 판정이다.
  - 엑셀 컬럼은 화면과 같다: 판정일시(KST), [단계], 대상 키 컬럼, 구분, 결과, 판정자, 코멘트, 버전.
