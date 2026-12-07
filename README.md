# 사내 판정 포털 (Internal Portal) — 저장소 뼈대

반도체 평가 데이터를 조회하고 항목별로 판정하는 사내 웹 포털의 **참고용 뼈대**입니다.
설계 문서(DB, 프론트엔드, 백엔드, 착수 로드맵)에서 정한 구조를 코드로 옮겨 둔 것으로, 1주차 기존 앱 분석 결과에 따라 수정해서 씁니다.

## 구성

```
.
├─ CLAUDE.md                 # 공통 개발 규칙 (Claude Code가 자동으로 읽음)
├─ backend/                  # FastAPI
│  ├─ app/core/              # 설정, 에러, 로깅, DB, 인증, 판정, 캐시, 프로젝트 등록, 표준 API
│  ├─ app/connectors/        # StarRocks, 사내 API, 메신저 봇 (+ 가짜 구현)
│  ├─ app/repositories/      # 저장소 계층 (PostgreSQL 구현, MongoDB 자리)
│  ├─ app/worker/            # 배치 스케줄러
│  ├─ app/projects/          # 프로젝트 모듈 (_template, change_point)
│  ├─ migrations/            # Alembic (core, judge, ops, cache 스키마)
│  └─ tests/                 # 권한 자동 검사, target_key, 프로젝트 등록
├─ frontend/                 # Vite + React + TypeScript + Tailwind
│  └─ src/
│     ├─ components/layout/  # 상단바(프로젝트) + 사이드바(탭)
│     ├─ components/common/  # ChartCard, JudgmentDialog, DataTable, ColorBySelector ...
│     ├─ lib/                # api, query, plotly 테마, 범례 그룹, 색 매핑, 단축키
│     ├─ pages/              # 홈, 판정 이력, 설정, 404
│     ├─ mocks/              # UI 미리보기용 가짜 API·데이터 (mode=mock에서만 번들에 포함)
│     └─ projects/           # registry.ts + 프로젝트별 탭 화면
├─ docs/
│  ├─ analysis/              # 기존 앱 분석 지시문과 결과물
│  ├─ decisions/             # 결정 문서 (팝업 차트 등)
│  ├─ design/                # 설계 문서 링크
│  └─ reference/             # 사내 기존 팝업 예시 넣는 곳
├─ legacy/                   # 기존 앱 코드 (읽기 전용)
├─ scripts/                  # new_project.py, check_codeowners.py, export_mock.py
├─ Dockerfile                # 프론트 빌드 → Python 이미지에 포함
├─ docker-compose.yml        # local: PostgreSQL + 앱 + worker
├─ .gitlab-ci.yml
└─ .gitlab/CODEOWNERS
```

## 처음 시작하기 (local)

사전 준비: Docker, Python 3.11, Node 20, 사내 npm·PyPI 미러 설정.

```bash
cp .env.example .env              # 값 채우기 (local은 기본값으로 동작)
docker compose up -d db           # PostgreSQL
make install                      # backend venv + frontend npm install
make migrate                      # 스키마 생성
make dev                          # 백엔드 :8000, 프론트 :5173 (프록시로 /api 연결)
```

브라우저에서 `http://localhost:5173` → local 환경에서는 가짜 사용자 선택 로그인이 뜹니다.
`USE_FAKE_CONNECTORS=true`(기본값)이면 StarRocks 없이 가짜 데이터로 동작합니다.

## UI만 먼저 보기 (백엔드·DB 없이)

```bash
cd frontend && npm run dev:mock     # 가짜 데이터로 화면 확인
npm run build:mock                  # 공유용 정적 파일 → frontend/dist-mock/
```

역할 바꾸기, 데이터 갱신, 공유 방법은 [docs/ui-preview.md](docs/ui-preview.md)를 본다.

## 자주 쓰는 명령

| 명령 | 내용 |
|---|---|
| `make dev` | 백엔드·프론트 개발 서버 |
| `make worker` | 배치 worker 실행 |
| `make test` | pytest + vitest |
| `make lint` | ruff + eslint |
| `make typecheck` | tsc |
| `make migrate` | Alembic 최신 스키마 적용 |
| `make new-project name=xxx label=화면이름 category=메뉴묶음 [kind=dashboard]` | 프로젝트(메뉴) 뼈대 생성 (기본 판정형) |
| `make infer-schema file=샘플.csv args="--date ... --dims ... --metric-cols ..."` | 기존 웹 샘플 CSV → 대시보드 `schemas_source.py` 초안 |

## 메뉴 구성

| 상단 메뉴 | 하위 메뉴 | 종류 |
|---|---|---|
| 변경점 관리 | (단일) | 판정형: 리스트 → 팝업 → 판정, 판정 이력 |
| 자동화 관리 | AutoA 자동화, AutoB, AutoC | 대시보드형: 판정 없이 지표만 (KPI · 추이 · 묶음별 비교 · 요약표) |
| 지수 관리 | 지수A, 지수B, 지수C, 지수D, 지수E, 지수F | 대시보드형 |

프로젝트 종류는 `config.py`의 `kind`("judgment" | "dashboard")로 정한다. 대시보드형에는 판정 코드·판정 이력·판정 권한이 없고
조회 권한(조회·담당자)만 있다. 하위 메뉴는 각각 독립 프로젝트(담당자·권한·VOC가 따로)이고, `registry.ts`의 `group`으로 묶는다.
자동화 관리·지수 관리는 가짜 데이터로 동작하는 뼈대다. 기존(임시) 웹 데이터를 붙이는 순서는 [docs/porting-guide.md](docs/porting-guide.md).

## 1주차: 기존 앱 분석

1. 기존 앱 코드를 `legacy/`에 복사
2. 사내 기존 팝업 예시를 `docs/reference/judgment-popup/`에 넣기 (스크린샷 + 코드 + README)
3. Claude Code에서 `docs/analysis/legacy-analysis-prompt.md`의 지시문 실행
4. 결과(`docs/analysis/01~05`)를 검토하고 설계 문서 수정 사항 확정

## 뼈대에서 직접 채워야 하는 부분 (TODO)

| 위치 | 내용 | 확인 필요 항목 |
|---|---|---|
| `backend/app/core/auth.py` `sso_login/sso_callback` | 회사 SSO 연동 (OIDC 또는 SAML) | SSO 방식 |
| `backend/app/connectors/starrocks.py` | 실제 API 요청·응답 형식, 파라미터 바인딩 | StarRocks API 스펙 |
| `backend/app/connectors/emp.py` | 사내 emp 테이블 조회 SQL | emp 테이블 위치 |
| `backend/app/connectors/notifier.py` | 사내 메신저 봇 발송 API | 봇 API 스펙 |
| `frontend/.npmrc`, `pip.conf` | 사내 미러 주소 | 미러 주소 |
| `Dockerfile` 베이스 이미지 | 사내 레지스트리 경로 | Docker 미러 |
| `.gitlab/CODEOWNERS` | 실제 GitLab 사용자명 | 담당자 |
| `frontend` shadcn/ui | `npx shadcn@latest init` 후 필요한 컴포넌트 추가 | — |

DB가 PostgreSQL이 아니라 MongoDB로 결정되면 `backend/app/repositories/mongo.py`를 구현하고 `DB_BACKEND=mongo`로 전환합니다 (프로젝트 코드는 변경 없음).
