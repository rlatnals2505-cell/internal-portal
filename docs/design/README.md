# 설계 문서

아래 문서는 Claude 문서로 작성되어 있습니다. 내용이 바뀌면 이 목록의 요약도 함께 고칩니다.

| 문서 | 링크 | 요약 |
|---|---|---|
| DB 구축 전략 — PostgreSQL vs MongoDB | https://claude.ai/artifact/5mdzmW6rVUt5zx3Knkn4kJ | 스키마(core/judge/ops/cache/prj_*), 판정 현재 상태 + 이력, 버전 충돌, 계정 분리 |
| 사내 웹앱 프론트엔드 설계 | https://claude.ai/artifact/2GjHBnpRHjy8frWxRYGpF1 | React+Vite+TS, 상단바 프로젝트·사이드바 탭, 중앙 큰 팝업, Plotly, 다크 모드 |
| 사내 웹앱 백엔드 설계 | https://claude.ai/artifact/6xpsmu6fn2TBiV1aq75Evo | 커넥터, API 규칙, 캐시·배치, SSO·권한, 모듈 구조, CI/CD |
| 사내 웹앱 착수 로드맵 | https://claude.ai/artifact/5R35aLG1A41uF214RwPn6Y | 기존 앱 분석 → 재설계 → 7주 일정과 관문 |

> 에이전트는 위 링크를 열 수 없을 수 있습니다. 분석·구현 전에 필요한 내용을 이 폴더에 마크다운으로 옮겨 두면 Claude Code가 참고할 수 있습니다 (예: `db.md`, `frontend.md`, `backend.md`).

## 핵심 결정 요약 (에이전트용)

- DB: PostgreSQL 우선 (불가 시 MongoDB 레플리카셋). 판정은 `judge.judgments`(현재) + `judge.judgment_history`(이력, INSERT만). `expected_version`으로 충돌 감지 → 409.
- 판정 대상 키: `make_target_key()` 한 곳에서만 생성. `KEY=VALUE|KEY=VALUE`, 대문자, 알파벳순.
- 데이터: StarRocks(HTTP+토큰), 조회 전용 사내 API. 모두 커넥터 경유. SQL은 파일, 값은 params.
- 갱신: realtime(짧은 캐시) / daily(07:00 배치 + 데이터 준비 확인, 09:00까지 대기).
- 권한: 신규 사용자 권한 없음 → 권한 요청 → manager 승인. 역할 viewer < judge < manager, 관리자 별도.
- 프론트: TanStack Query(서버 데이터), URL(필터·정렬·팝업), DB(사용자 설정), Zustand(팝업 내부).
- 팝업: 판정 영역 오른쪽 고정, 저장 후 다음, 단축키, 다음 항목 미리 받기, 범례 기준 전환은 프론트에서 그룹 나누기.
- 리스트: 약 100건 클라이언트 처리, 기본 조회 2개월 + 미판정.
- 스타일: 디자인 시스템 v2 (`docs/decisions/design-system-v2.md`, 2026-12-06 확정). 무채색 바탕 + 딥 네이비 강조, Pretendard, 다크 모드, 색은 테마 변수만. 토큰 값은 `frontend/src/styles.css` 한 곳. 기본 부품(components/ui, Radix)은 npm 미러 확인 후.
