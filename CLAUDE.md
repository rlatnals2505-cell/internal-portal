# 사내 판정 포털 — 공통 개발 규칙

이 파일은 저장소 전체에 적용되는 규칙이다. 관리자만 수정한다.
각 프로젝트 폴더의 `CLAUDE.md`는 그 프로젝트의 요구사항과 데이터 설명을 담는다. 두 파일이 충돌하면 이 파일이 우선한다.

## 1. 앱 개요

- 반도체 평가 데이터를 조회하고 항목별로 판정하는 사내 웹 포털. 사용자 약 70명, 회사 SSO 로그인.
- 여러 프로젝트를 하나의 앱에 모듈로 붙인다. 프로젝트마다 담당자 1명이 있다.
- 구성: FastAPI(백엔드 + 빌드된 프론트 서빙) + React(Vite, TypeScript) + PostgreSQL + 배치 worker.
- 데이터 출처: StarRocks(HTTP + 토큰, SQL 실행)와 조회 전용 사내 API. 모두 `backend/app/connectors/`를 거친다.
- 설계 문서: `docs/design/README.md`에 링크가 있다. 설계와 다르게 구현해야 하면 먼저 이슈로 제기한다.

## 2. 작업 범위 규칙 (가장 중요)

- **자기 프로젝트 폴더 밖은 수정하지 않는다.**
  - 백엔드: `backend/app/projects/<name>/`
  - 프론트: `frontend/src/projects/<name>/`
- 아래 경로는 core이며 관리자 승인 없이 수정하지 않는다. 변경이 필요하면 코드를 고치지 말고 이슈 초안을 작성한다.
  - `backend/app/core/`, `backend/app/connectors/`, `backend/app/repositories/`, `backend/app/worker/`, `backend/migrations/`
  - `frontend/src/components/`, `frontend/src/lib/`, `frontend/src/pages/`
  - CI 설정, Dockerfile, 이 파일
- **프로젝트끼리 서로 import 하지 않는다.** 공통이 필요하면 core에 요청한다.
- `legacy/`는 읽기 전용 참고 자료다. 수정하지 않고, 코드를 그대로 복사하지 말고 새 구조에 맞게 재구현한다.

## 3. 폐쇄망 규칙

- 외부 URL(CDN, Google Fonts, 외부 이미지, 외부 API)을 코드에 넣지 않는다.
- 패키지는 사내 npm·PyPI 미러에서만 설치한다 (`frontend/.npmrc`, `pip.conf`).
- 폰트는 Pretendard npm 패키지, 아이콘은 lucide-react, 차트는 `plotly.js-cartesian-dist-min`만 쓴다.

## 4. 백엔드 규칙

- 외부 데이터는 반드시 커넥터로 조회한다. `httpx`/`requests`를 프로젝트 코드에서 직접 쓰지 않는다.
- SQL은 `projects/<name>/queries/*.sql` 파일로만 둔다. 코드 안 문자열 SQL 금지.
- **사용자 입력을 SQL 문자열에 이어 붙이지 않는다.** 값은 커넥터의 `params`로 넘기고, 컬럼명 같은 식별자는 프로젝트 설정의 허용 목록에 있는 것만 쓴다.
- 모든 API는 Pydantic 응답 모델을 갖는다. JSON 필드명은 snake_case, 시각은 시간대 포함 ISO 8601.
- 모든 API는 권한 의존성을 선언한다: `Depends(require_project_role("viewer" | "judge" | "manager"))` 또는 `Depends(current_user)`. 선언이 없으면 `tests/test_permissions.py`가 실패한다.
- 에러는 `app.core.errors.AppError`의 코드로 던진다. 외부 시스템 에러 원문, SQL, 스택 트레이스를 응답에 넣지 않는다.
- 판정 저장은 `app.core.judgment.save_judgment()`로만 한다. 판정 테이블에 직접 쓰지 않는다.
- target_key는 `app.core.target_key.make_target_key()`로만 만든다.
- 그래프 데이터는 컬럼 단위 JSON(`{"x": [...], "y": [...]}`)으로 보낸다.
- 시간은 DB에 UTC(TIMESTAMPTZ)로 저장하고, 표시용 변환은 프론트에서 한다.

## 5. 프론트엔드 규칙

- 서버 데이터는 TanStack Query로만 다룬다. 컴포넌트에서 `fetch`를 직접 부르지 않고 `src/lib/api.ts`를 쓴다.
- 탭·필터·정렬·열린 팝업은 URL 검색 파라미터에 둔다. 사용자 설정은 `/api/preferences`로 DB에 저장한다.
- **색은 테마 변수만 쓴다** (`bg-background`, `text-foreground`, `var(--chart-1)` 등). `#fff`, `bg-white` 같은 고정 색 금지. 다크 모드가 깨진다.
- Plotly 그래프는 `components/common/ChartCard.tsx`를 통해서만 그린다. 테마·정리(purge)·WebGL 관리가 여기 들어 있다.
- 점 1,500개 이상은 `scattergl`, 미만은 `scatter`. 범례 그룹 나누기는 `lib/groupTraces.ts`를 쓴다.
- 판정 색은 프로젝트 meta의 `result_codes[].color`에서만 가져온다. 범례 팔레트에는 빨강·초록 계열을 쓰지 않는다.
- 숫자 컬럼은 `tabular-nums` + 오른쪽 정렬.
- 새 공통 부품이 필요하면 프로젝트 폴더 안에 임시로 만들고 이슈로 core 이관을 요청한다.

## 6. 새 프로젝트 추가

```bash
make new-project name=spc_monitor
```

1. `backend/app/projects/<name>/config.py`, `schemas_source.py`, `queries/*.sql` 작성
2. `service.py`의 `list_items`, `item_detail`, `judgment_evidence` 구현
3. `fakes.py`로 가짜 데이터 생성 (실제 데이터는 저장소에 넣지 않는다)
4. `frontend/src/projects/<name>/` 탭 화면 구성 후 `frontend/src/projects/registry.ts`에 등록 요청
5. `tests/` 작성 → `make test` 통과 → MR

## 7. 작업 완료 전 확인

```bash
make lint      # ruff, eslint
make typecheck # mypy(선택), tsc
make test      # pytest, vitest
```

모두 통과해야 MR을 올린다. 실패를 고치기 위해 테스트를 지우거나 약하게 만들지 않는다.

## 8. 문서

- 결정이 필요한 사항은 `docs/decisions/`에 문서로 남기고, 확정 전에는 구현하지 않는다.
- 현재 보류 중: `docs/decisions/popup-charts-decision.md` (팝업 차트 렌더링 방식).
