# UI 미리보기 (mock 모드)

백엔드와 DB 없이 프론트 화면만 띄워 보고 공유하는 방법이다. 사용자·담당자에게 화면을 먼저 보여 주고 의견을 받을 때 쓴다.

- 데이터는 모두 가짜다. 백엔드 `fakes.py`에서 뽑은 JSON을 쓴다.
- 판정, 권한 요청, 멤버 변경은 **그 브라우저의 localStorage에만** 저장된다. 다른 사람에게는 보이지 않는다.
- 일반 빌드(`npm run build`)에는 mock 코드가 들어가지 않는다. 섞이면 빌드가 실패한다(`scripts/check-no-mock.mjs`).

## 실행

```bash
cd frontend
npm run dev:mock        # http://localhost:5173 — 코드 수정이 바로 반영된다
```

화면 왼쪽 아래 **미리보기 막대**에서 다음을 할 수 있다.

- **내 역할**: 담당자, 판정자, 조회자, 권한 없음 중에서 고른다. 역할마다 보이는 화면과 버튼이 다르다.
- **초기화**: 이 브라우저에서 바꾼 판정 등을 처음 상태로 되돌린다.

**디자인 시스템 v2 시안**은 `#/__design`에서 본다 (예: http://localhost:5173/#/__design).
`docs/decisions/design-system-v2.md` 5절의 시안 화면으로, 다음을 보여 준다:
- 토큰 견본과 대비 측정값
- 기본 부품 (라이트·다크 × 보통·촘촘 네 조합)
- 목 데이터로 만든 판정 목록과 팝업

값은 `src/mocks/design/design-v2.css` 한 곳에 있고, 미리보기에서만 연결되어 운영 화면과 운영 빌드에는 들어가지 않는다.

## 공유

```bash
cd frontend
npm run build:mock      # → frontend/dist-mock/ (정적 파일)
npm run preview:mock    # 빌드 결과를 로컬에서 확인 (http://localhost:4173)
```

`dist-mock/` 폴더는 아무 정적 웹 서버에 올리면 열린다.

- 상대 경로와 해시 주소(`#/p/...`)를 쓰므로 어느 경로에 올려도 된다. 예: 사내 웹 서버의 `/preview/portal/`.
- 받는 사람이 직접 띄울 때는 `python -m http.server 8080 -d dist-mock`처럼 띄운다.
- `index.html`을 더블클릭(file://)하면 브라우저 보안 정책 때문에 열리지 않는다. 반드시 웹 서버로 띄운다.

## 가짜 데이터 갱신

프로젝트의 `fakes.py`, `config.py`, `service.py`를 바꿨으면 데이터를 다시 뽑는다. 백엔드 가상환경에서 실행한다.

```bash
cd backend
python ../scripts/export_mock.py   # → frontend/src/mocks/data/<project>/
```

- 등록된 모든 프로젝트(`_template` 제외)의 meta, 목록, 상세 표본 6개를 내보낸다.
- 상세는 표본을 항목마다 돌려 쓴다. 점이 가장 많은 항목(성능 확인용)은 표본에 들어 있으면 원래 데이터 그대로다.
- 날짜는 화면을 여는 시각 기준으로 옮겨진다. 그래서 언제 열어도 기본 조회 기간 안에 데이터가 보인다.
- 새 프로젝트를 미리보기에 넣으려면 `fakes.py`를 작성하고 이 스크립트를 다시 실행한 뒤 `registry.ts`에 등록한다.

## 화면을 먼저 만든 API (백엔드 미구현)

아래 화면은 mock 모드에서만 데이터가 나온다. 실제 서버에서는 404 오류 상태로 보인다. 백엔드를 구현할 때는 `frontend/src/mocks/server.ts`의 응답 모양과 `frontend/src/lib/types.ts`의 타입에 맞춘다. 모든 응답에는 Pydantic 응답 모델과 권한 의존성을 둔다(CLAUDE.md 4장).

| 화면 | 메서드·경로 | 권한 | 응답 |
|---|---|---|---|
| 설정 › 권한 요청 | `GET /api/projects/{code}/access-requests?status=pending` | manager | `AccessRequestRow[]` |
| 설정 › 멤버 | `GET /api/projects/{code}/members` | manager | `Member[]` |
| 설정 › 멤버 | `PUT /api/projects/{code}/members/{emp_no}` body `{role}` | manager | `{ok}` (감사 로그 남김) |
| 설정 › 멤버 | `DELETE /api/projects/{code}/members/{emp_no}` | manager | `{ok}` (감사 로그 남김) |
| 설정 › 배치 | `GET /api/projects/{code}/batches` | manager | `BatchJobStatus[]`: 작업별 일정 + 최근 실행 1건 (`ops.batch_run`) |

판정 이력 탭(`GET /api/projects/{code}/judgments`)은 2026-12-07에 백엔드를 구현했다 (`docs/decisions/excel-export-decision.md` 6절).

이미 있는 API: 승인·거절(`POST .../access-requests/{id}/decide`), 재실행(`POST .../batches/{job}/rerun`).

정해야 할 것:

- `from`, `to`의 날짜 경계: 판정 이력은 KST로 정했다(2026-12-07). 판정 대상 목록 API는 프로젝트 service가 KST 날짜로 처리한다.
- 담당자가 자기 자신을 내보내거나 마지막 담당자를 내보내는 것을 막을지.
