# 디자인 시스템 v2 결정 (확정)

- 상태: **확정** (2026-12-06, 관리자). 7절 2단계(토큰)까지 운영 화면에 반영. 3단계(기본 부품)는 질문 4(사내 npm 미러) 확인 전까지 **보류**.
- 결정 주체: 관리자. 단계마다 이 문서 7절 순서대로 진행한다.
- 관련 문서: `docs/design/README.md`(현재 스타일 요약), `docs/decisions/popup-charts-decision.md`(팝업 차트 렌더링, 보류 중)

## 1. 배경: 지금 무엇이 부족한가

현재 화면은 아이보리 바탕, 딥 네이비 강조색 하나, 6px 모서리, 그림자 없는 카드로 겉모습은 일관되어 있다. 하지만 그 일관성을 지켜 줄 기반이 색 변수뿐이다.

| 영역 | 현재 상태 | 문제 |
|---|---|---|
| 글자 크기 | 기준 없음. `text-[0.65rem]`, `[0.7rem]`, `[0.95rem]`, `[11px]`, `[1.75rem]`, `[2.25rem]` 등이 파일마다 흩어져 있다 | 같은 역할(KPI 숫자, 작은 라벨)이 화면마다 크기가 다르다 |
| 페이지 폭과 간격 | 페이지마다 다르다. 폭 1100~1600px, 섹션 간격 gap-6~gap-16 | 메뉴를 옮겨 다닐 때 화면이 흔들려 보인다 |
| 상태 색 | `--danger` 하나뿐이고, 값 `#9b2f2f`가 change_point의 NG 판정 색과 같다 | 오류 표시와 NG 판정이 구분되지 않는다. 성공·경고·안내 색이 없다 |
| 기본 부품 | 네이티브 `<select>`, `<input type=date>`, `window.confirm`을 쓴다. FilterBar의 멀티 선택은 실제로는 단일 선택이다 | OS와 다크 모드에서 모양이 제각각이다. 확인 창이 브라우저 기본 창이다 |
| 로딩·빈 상태 | "불러오는 중…" 글자뿐이고 여백도 `p-6`, `p-10`, 인라인 `<p>`로 제각각이다 | DataTable은 로딩 중에도 "조건에 맞는 항목이 없습니다"를 보여 준다 |
| 차트 카드 | 최대화 버튼에 동작이 없다. 자리표시는 "그래프 준비 중" 글자뿐이다 | 눌러도 아무 일이 없는 버튼이 있다 |
| 판정 팝업 | 결과 버튼이 result_code 색을 쓰지 않고 선택 시 모두 네이비로 채워진다. 저장 안 된 변경은 `window.confirm`으로만 알 수 있다 | 판정 결과를 색으로 바로 알아볼 수 없다 |
| 문서 | `docs/design/README.md`는 "shadcn/ui + Tailwind"라고 하지만 shadcn과 Radix는 설치되어 있지 않다. 원본 설계는 저장소 밖 링크에만 있다 | 새로 온 개발자가 기준을 찾을 곳이 없다 |

판정 화면 대부분은 프로젝트 폴더에서 `<JudgePage code=…/>`, `<DashboardPage code=…/>`를 부르는 얇은 래퍼다. 그래서 core 부품을 바꾸면 모든 프로젝트 화면에 한꺼번에 반영된다.

## 2. 목표와 범위

목표: 70명이 하루 종일 쓰는 **데이터 판정 도구**에 맞게, 숫자와 그래프가 잘 읽히고 화면 사이 이동이 일관되며 다크 모드에서도 같은 품질을 내는 디자인 시스템.

범위에 들어가는 것:
- 토큰(색·글자·간격·밀도·모서리·그림자)
- 기본 부품(`components/ui/`)과 패턴 부품(`components/common/`, `components/layout/`)
- 모든 core 페이지의 이관
- 프로젝트별 result_code 색 권장 값

범위에 들어가지 않는 것:
- 팝업 차트 렌더링 방식(보이는 것만 그리기, WebGL 상한). `popup-charts-decision.md`에서 정한다.
- 백엔드 API 구조

## 3. 방향 제안: "계측 도구" 성격의 차분한 데이터 UI

| 원칙 | 뜻 |
|---|---|
| 데이터가 주인공 | 바탕과 틀은 무채색으로 물러나고, 색은 데이터·판정·상태에만 쓴다 |
| 색에는 역할이 하나씩 | 강조색은 "누를 수 있음·선택됨", 상태 색은 "시스템 상태", 판정 색은 "판정 결과", 차트 색은 "범례 구분". 서로 겹치지 않는다 |
| 촘촘하되 답답하지 않게 | 표는 한 화면에 더 많은 행이 보이게 하고, 사용자가 밀도를 고를 수 있다 |
| 기다림과 빈 결과를 구분 | 로딩, 빈 결과, 오류가 모양으로 구분된다 |
| 키보드로 끝까지 | 필터부터 표, 팝업, 판정 저장, 다음 항목까지 마우스 없이 갈 수 있다 |

### 현재와 비교

| 항목 | 현재 | 제안 |
|---|---|---|
| 바탕 | 따뜻한 아이보리 `#f7f5f1` | **확정**: 중립 회색(slate 계열, 아주 약간 차가운 기운) 12단계 |
| 강조색 | 딥 네이비 `#1f3a5f` | 네이비 유지(회사 색이 정해지면 `--primary`만 교체) |
| 상태 색 | danger 1개 | info·success·warning·danger 4개 + 각각 옅은 배경색 |
| 글자 | 루트 15px, 임의 크기 | 루트 14px, 6단계 스케일 |
| 표 행 높이 | 44px 고정 | comfortable 40px / compact 32px 사용자 선택 |
| 모서리 | 전부 6px | 컨트롤 6px, 카드·팝업 8px |
| 그림자 | 카드에도 같은 그림자 1종 | 카드는 그림자 없음, 떠 있는 요소(팝오버·다이얼로그·토스트)만 2단계 |
| 페이지 폭 | 1100~1600px | 일반 1440px 하나, 판정·대시보드 화면은 전체 폭 |

바탕을 무채색으로 바꾸는 이유: 아이보리 바탕 위에서는 차트 팔레트와 판정 색이 노랗게 물들어 보이고, 다크 모드의 "따뜻한 먹색"과 차트 색의 대비가 화면마다 다르게 느껴진다. 무채색 바탕이면 색이 데이터에만 남는다.

## 4. 토큰 초안

값은 초안이다. 5절 시안에서 라이트와 다크 각각 대비를 확인한 뒤 확정한다(본문 4.5:1 이상, 큰 글자와 아이콘 3:1 이상).

### 4.1 색

회색 12단계(`--gray-1` 가장 밝음 ~ `--gray-12` 가장 어두움)를 먼저 두고, 화면 코드는 아래 **의미 토큰만** 쓴다. 회색 단계를 화면 코드에서 직접 쓰지 않는다.

| 의미 토큰 | 용도 | 라이트 초안 | 다크 초안 |
|---|---|---|---|
| `--background` | 페이지 바탕 | `#f6f7f9` | `#111316` |
| `--surface` | 카드·표·사이드 패널 | `#ffffff`에 가까운 회색 | `#181b1f` |
| `--surface-raised` | 팝오버·다이얼로그·토스트 | `--surface`와 같고 그림자로 구분 | `#1f2328` |
| `--muted` | 표 머리, 보조 면 | `#eef0f3` | `#1d2025` |
| `--border` / `--border-strong` | 구분선 / 입력 상자 테두리 | `#e2e5ea` / `#cfd4db` | `#2a2e34` / `#3a3f47` |
| `--foreground` / `--muted-foreground` | 본문 / 보조 글자 | `#16191d` / `#5b636e` | `#e8eaed` / `#9aa2ad` |
| `--primary` / `--primary-foreground` | 주요 버튼, 선택 표시, 링크 | `#1f3a5f` / 흰색 계열 | `#9db4d6` / `#111316` |
| `--primary-subtle` | 선택된 행·메뉴 배경 | 네이비 8% 정도 | 네이비 18% 정도 |
| `--ring` | 포커스 테두리 | `--primary`와 같음 | `--primary`와 같음 |
| `--info`, `--success`, `--warning`, `--danger` | 시스템 상태 글자·아이콘 | 파랑·청록·호박·적갈 | 각각 밝게 |
| `--*-subtle` | 위 상태의 옅은 배경 | 각 상태 색 10% 정도 | 각 상태 색 16% 정도 |

`bg-white`, `#fff` 같은 고정 색 금지 규칙은 그대로 유지한다. Tailwind 클래스는 `bg-surface`, `text-muted-foreground`, `border-border-strong`처럼 의미 토큰 이름으로만 노출한다.

### 4.2 판정 색과 상태 색 분리

판정 색은 지금처럼 프로젝트 meta의 `result_codes[].color` / `color_dark`에서만 온다. 다만 상태 색과 헷갈리지 않도록 아래 규칙을 둔다.

- `--danger`(시스템 오류)는 적갈 계열로 두고, NG 판정 권장 색과 명도·채도를 다르게 한다. 오류 표시는 항상 아이콘을 함께 쓴다.
- 프로젝트 `config.py`의 판정 색 권장 값을 이 문서 확정 시 표로 싣는다. `_template/config.py`의 Material 빨강·초록(`#c62828` / `#2e7d32`)은 새 바탕에서 너무 튀므로 권장 값으로 바꾼다.
- 판정 결과는 색만으로 구분하지 않는다. 뱃지와 버튼에 항상 글자(OK/NG 등)를 같이 쓴다(색각 이상 대응).

### 4.3 차트 색

- `--chart-1..12`와 `--chart-other`는 이름을 유지하고 값만 새 바탕에 맞춰 다시 고른다. `lib/colorMap.ts`(값별 고정 색 슬롯)와 `lib/plotlyTheme.ts`(`themedLayout()`)는 변수 이름이 같으면 고칠 필요가 없다.
- 빨강·초록 계열 제외 규칙은 유지한다. 현재 `--chart-5`(`#b5487a`, 자홍)와 `--chart-6`(`#6b7a1a`, 올리브)은 경계에 가까우므로 교체 후보로 본다.
- 축·격자·글자 색(`--chart-axis`, `--chart-grid`, `--chart-text`)은 회색 스케일에서 가져온다.

### 4.4 스캐터 범례: 색과 모양을 함께 바꾼다

판정 팝업의 스캐터에서 범례 값(장비, 레시피 등)마다 **색과 마커 모양을 둘 다** 다르게 한다.

이유:
- 12색 팔레트 안에 비슷한 색 쌍이 있다(파랑 1·8, 주황 2·9, 보라 3·11, 청록 4·10). 점이 작고 많으면 색만으로는 잘 구분되지 않는다.
- 색각 이상이 있는 사용자, 흑백 인쇄, 캡처 공유에서도 범례 값을 구분할 수 있다.
- 점이 겹친 구간에서 어느 그룹이 위에 있는지 모양으로 알아볼 수 있다.

규칙:
- **모양은 색 자리(slot)에 묶는다.** `lib/colorMap.ts`의 `assignColorSlots()` 결과를 그대로 쓰고 새 해시를 만들지 않는다. 그래서 같은 값은 팝업 안의 모든 그래프와 다음 항목에서도 늘 같은 색, 같은 모양이다(`popup-charts-decision.md` 5절의 "같은 값은 같은 색" 규칙을 모양까지 넓힌 것).
- 모양은 작은 크기에서도 구분되는 6종만 쓴다: `circle`, `square`, `diamond`, `triangle-up`, `triangle-down`, `x`. 12개 자리에 각 모양을 두 번씩 배정하고, **비슷한 색 쌍에는 반드시 다른 모양**을 준다.

| 자리 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 모양 | circle | square | diamond | triangle-up | triangle-down | x | square | diamond | triangle-up | circle | x | triangle-down |

  비슷한 색 쌍 확인: 1 원 / 8 마름모, 2 사각 / 9 삼각, 3 마름모 / 11 X, 4 삼각 / 10 원. 2단계에서 차트 팔레트를 다시 고르면 이 표도 새 팔레트의 비슷한 색 쌍 기준으로 다시 맞춘다.
- "기타" 묶음은 회색(`--chart-other`) 속 빈 원(`circle-open`)으로 그려 상위 그룹보다 눈에 덜 띄게 한다.
- 점 크기는 4px에서 6px로 키운다(모양을 알아볼 수 있는 최소 크기). 점이 1,500개 이상인 그래프는 불투명도 0.7로 겹침을 줄인다. 범례 마커는 `legend.itemsizing: "constant"`로 같은 크기로 보이게 한다.
- 적용 대상은 `kind`가 scatter인 그래프만이다. 선(line), 박스(box), 막대(bar) 그래프는 지금처럼 색만 쓴다.
- 범례 기준 선택(ColorBySelector) 옆에 **"모양 구분" 켜기·끄기**를 둔다. 기본은 켬이고, 사용자 선택은 `/api/preferences`에 저장한다. 끄면 지금처럼 원 하나로 그린다.

구현 위치(모두 core):
- `lib/colorMap.ts`: 모양 표 `SYMBOLS`와 `symbolFor(value, slots)` 추가. `colorFor()`와 같은 방식으로 자리 → 모양을 돌려준다.
- `components/common/ChartCard.tsx`: scatter trace의 `marker`에 `symbol`, `size`, `opacity`를 넣는다. trace마다 값 하나만 넣으므로 점 단위 배열이 늘지 않고 성능 부담이 거의 없다.
- `components/common/chartStore.ts`, `ColorBySelector.tsx`: "모양 구분" 상태와 토글.
- `lib/colorMap.test.ts`: 값이 12개 이하일 때 (색, 모양) 쌍이 겹치지 않는지, 같은 입력이면 같은 결과인지, "기타"가 항상 회색 속 빈 원인지 검사.

확인할 것:
- 점이 1,500개 이상이면 `scattergl`로 그린다. 위 6종이 `scattergl`에서도 SVG와 같게 그려지는지 시제품에서 확인한다.
- 모양을 넣은 뒤에도 `popup-charts-decision.md` 6절 성능 목표(첫 그래프 1초, 범례 전환 0.3초)를 지키는지 잰다.

### 4.5 글자

루트 크기를 15px에서 14px로 낮추고 아래 6단계만 쓴다. `text-[…]` 임의 값은 쓰지 않는다.

| 토큰 | 크기 / 줄간격 | 용도 |
|---|---|---|
| `--text-xs` | 12 / 16 | 표 머리, 라벨, 그래프 부제 |
| `--text-sm` | 13 / 18 | 표 본문, 필터, 버튼 |
| `--text-base` | 14 / 20 | 본문 |
| `--text-lg` | 16 / 24 | 카드·섹션 제목 |
| `--text-xl` | 20 / 28 | 페이지 제목 |
| `--text-2xl` | 28 / 34 | KPI 숫자 (한 가지 크기로 통일) |

- 글꼴은 Pretendard 그대로. 숫자가 들어가는 곳은 모두 `tabular-nums`, 숫자 컬럼은 오른쪽 정렬(기존 규칙).
- `.overline`처럼 대문자·넓은 자간 라벨은 영문 그룹 이름에만 쓰고, 한글 섹션 제목에는 쓰지 않는다.

### 4.6 간격·레이아웃·밀도

- 간격은 Tailwind 기본 4px 단위를 쓰되, 섹션 사이는 `--section-gap`(24px)과 `--section-gap-lg`(40px) 두 가지만 쓴다.
- 페이지 틀은 `PageContainer` 하나로 만든다. `size="default"`는 최대 1440px, `size="full"`은 판정·대시보드 화면용 전체 폭. 좌우 여백은 `--page-px`(24px, 넓은 화면 32px).
- 밀도는 `<html data-density="comfortable|compact">`로 바꾸고, 아래 변수만 달라진다. 사용자 선택은 `/api/preferences`에 저장한다.

| 변수 | comfortable | compact |
|---|---|---|
| `--row-h` (표 행) | 40px | 32px |
| `--control-h` (입력·버튼) | 36px | 30px |
| `--cell-px` (셀 좌우 여백) | 16px | 10px |

### 4.7 모서리·그림자·움직임

- 모서리: 컨트롤 6px, 카드·팝업 8px, 뱃지는 완전히 둥글게.
- 그림자: 카드에는 쓰지 않는다. `--shadow-popover`(팝오버·드롭다운·토스트)와 `--shadow-dialog`(다이얼로그) 두 가지만.
- 움직임: 나타나기·사라지기 120~180ms. `prefers-reduced-motion`이면 없앤다(기존 규칙 유지).

## 5. 시안으로 확인하는 방법

- 목 모드(`npm run dev:mock`, `docs/ui-preview.md`)에 디자인 미리보기 화면(예: `/__design`)을 둔다. 운영 빌드에는 들어가지 않게 목 모드에서만 연결한다.
- 미리보기 화면에 보여 줄 것:
  1. 토큰 견본: 회색 스케일, 의미 색, 상태 색, 차트 12색, 글자 6단계
  2. 기본 부품 전부(6절 표)
  3. 실제 목 데이터로 만든 판정 목록 한 장과 판정 팝업 한 장
- 라이트·다크 × comfortable·compact 네 조합을 나란히 본다.
- 방향을 비교하고 싶으면 같은 화면에서 토큰 묶음만 바꿔 본다(예: 무채색 바탕 / 지금의 아이보리 바탕).

## 6. 부품 구성

### 6.1 기본 부품: `frontend/src/components/ui/` (신설)

shadcn 방식(코드를 저장소에 복사해 직접 소유)으로 만든다. 접근성(포커스 가두기, 키보드, aria)은 Radix 프리미티브에 맡긴다.

| 부품 | 대체할 것 |
|---|---|
| Button (primary / secondary / ghost / danger, sm / md) | `.btn`, `.btn-primary`, `.btn-sm`, `.btn-ghost` |
| Input, Textarea, Label | `.field`, `.field-label` |
| Select, Combobox(멀티 선택·검색) | FilterBar·ColorBySelector·AdminBoard·AdminPage의 네이티브 `<select>` |
| DatePicker, DateRangePicker | `<input type=date>` |
| Dialog, AlertDialog | JudgmentDialog의 바깥 틀, `window.confirm`(JudgmentDialog, AdminBoard, AdminPage, MockBanner) |
| Popover, DropdownMenu, Tooltip | 상단바 "더보기", 컬럼 표시 메뉴, 아이콘 버튼 설명 |
| Tabs, SegmentedControl | 페이지 탭, 테마·밀도 전환 |
| Skeleton, EmptyState, Spinner | "불러오는 중…" 문구, 빈 결과 문구 |
| Toast | 판정 저장·관리자 작업 완료 알림 |
| Card(머리·본문·바닥 칸), Badge | `.surface`, 상태 뱃지 |

필요한 패키지: `@radix-ui/react-*`(dialog, alert-dialog, popover, dropdown-menu, select, tooltip, tabs, toast), `class-variance-authority`, `tailwind-merge`, `react-day-picker`, `cmdk`(Combobox). **사내 npm 미러에 있는지 먼저 확인한다**(9절 질문 4).

공용 함수: 클래스 합치기 `cn()`은 `lib/cn.ts`에 둔다. 다크 모드 판단은 `lib/theme.ts`의 훅 하나로 모은다(지금은 StatusBadge와 SummaryStats에 `matchMedia` 코드가 따로 있다).

### 6.2 패턴 부품 개편

| 부품 | 바꿀 내용 |
|---|---|
| AppLayout (TopBar, SideBar) | 새 토큰으로 다시 그림. 테마 전환을 라이트/다크/시스템 3단으로(지금은 2단), 밀도 전환 추가. `PageContainer` 도입 |
| DataTable | 로딩 시 스켈레톤 행, 빈 결과와 로딩 구분, 밀도 대응, 컬럼 표시 메뉴(기존 TODO) |
| FilterBar | 새 Select·Combobox·DateRangePicker로 교체, 적용된 필터를 칩으로 표시, 진짜 멀티 선택 |
| SummaryStats, Admin의 Kpi, Dashboard KPI | 하나의 `StatTile`로 통일(숫자 크기 `--text-2xl` 하나) |
| ChartCard | 스켈레톤 자리표시, "데이터 없음" 상태, 최대화 버튼을 Dialog로 연결, 스캐터 범례별 마커 모양(4.4절). 렌더링 방식은 건드리지 않음 |
| JudgmentDialog | Radix Dialog로 포커스 가두기와 aria 처리. 결과 버튼에 result_code 색 사용(선택 시 채움, 미선택 시 색 점 + 글자). 저장 안 됨 표시와 AlertDialog 확인 |
| ErrorState, StatusBadge, VocStatusBadge, NoticeList | 새 토큰과 Badge로 맞춤. ErrorState는 `--danger` 대신 상태 아이콘 + 글자 |

## 7. 진행 순서

| 단계 | 내용 | 끝났다는 기준 |
|---|---|---|
| 0. 기준선 | `make lint`, `make typecheck`, `make test`가 지금 코드에서 통과하는지 확인. 디자인 작업 전에 git 기준점을 만든다 | 세 명령 모두 통과 |
| 1. 결정 | 이 문서 9절 확정, 5절 시안 확인 | 상태를 "확정"으로 바꿈 |
| 2. 토큰 | `styles.css` 재작성. 기존 클래스(`.btn`, `.surface`, `.data-table` 등)는 새 토큰 위에서 당분간 유지해 이관 전 화면이 깨지지 않게 한다 | 모든 화면이 라이트·다크에서 깨짐 없이 보임 |
| 3. 기본 부품 | `components/ui/` 작성, 미리보기 화면에 전부 표시 | 미리보기 화면에서 네 조합 모두 확인 |
| 4. 패턴 부품 | 6.2절 | 판정 목록·팝업이 새 부품으로 동작 |
| 5. 페이지 이관 | Home → JudgePage → DashboardPage → JudgmentHistory → ProjectSettings → ProjectVoc → AdminPage. 손으로 짠 표·필터를 DataTable·FilterBar로 교체 | 임의 글자 크기·네이티브 select·`window.confirm`이 `src/`에서 사라짐 |
| 6. 정리 | 임시로 남긴 옛 클래스 삭제, `docs/design/README.md`를 이 문서 기준으로 갱신, 프로젝트 담당자에게 판정 색 권장 값 공지 | 옛 클래스 사용처 0 |

단계마다 MR 하나로 올린다. 다른 작업이 같은 core 파일을 고치는 중이면 그 작업이 끝난 뒤 시작한다.

## 8. 검증

- 단계마다 `make lint`, `make typecheck`, `make test` 통과.
- 목 모드에서 모든 페이지를 라이트·다크 × comfortable·compact로 확인.
- `src/`에서 고정 색(`#…`, `bg-white`, `text-gray-*`)과 `text-[…]` 임의 크기를 검색해 0건인지 확인(`styles.css`의 토큰 정의는 제외).
- 차트: 테마를 바꾸면 Plotly 축·격자·글자 색이 따라오는지, 범례 팔레트에 빨강·초록 계열이 없는지, 판정 색과 상태 색이 구분되는지.
- 판정 팝업 성능이 `popup-charts-decision.md` 6절 목표(첫 그래프 1초, 범례 전환 0.3초, 저장 후 다음 0.5초)보다 나빠지지 않았는지 개편 전후로 잰다.
- 키보드만으로 필터 → 표 → 팝업 → 판정 저장 → 다음 항목까지 갈 수 있고, 포커스 위치가 항상 보이는지.

## 9. 결정 사항과 남은 확인

| # | 질문 | 결정 (2026-12-06) | 상태 |
|---|---|---|---|
| 1 | 바탕 톤 | 무채색 | 확정 |
| 2 | 강조색 | 딥 네이비 유지. 회사 대표 색이 정해지면 `--primary`만 교체 | 확정 |
| 3 | 표 기본 밀도 | comfortable(행 40px). 사용자가 compact로 바꿀 수 있음 | 확정 |
| 4 | 부품 기반 | Radix + shadcn 방식. 사내 npm 미러에 6.1절 패키지가 없으면 미러 등록을 요청하고, 직접 구현은 최후 수단 | **미러 확인 대기 (3단계 보류)** |
| 5 | 판정 색 권장 값 적용 범위 | 권장 값 표를 공지하고 `_template/config.py` 기본값까지 변경. 기존 프로젝트 설정은 각 담당자가 확인 후 변경 | 확정 |
| 6 | 엑셀 다운로드·컬럼 헤더 필터를 DataTable 개편에 포함할지 | 엑셀 다운로드는 **추가 확정**. 설계는 `excel-export-decision.md`이고, 4단계 DataTable 개편 때 도구 줄에 "엑셀" 버튼을 함께 넣는다. 컬럼 헤더 필터는 필요 여부 미정 | 엑셀 확정 / **컬럼 필터 확인 대기** |
| 7 | 마커 모양의 기준 | 색과 같은 범례 기준에 모양을 함께 바꾼다(4.4절). 모양 기준을 따로 고르는 확장은 1차 적용 후 필요하면 검토 | 확정 |

남은 확인:
- 4번: 사내 npm 미러에 `@radix-ui/react-*`, `class-variance-authority`, `tailwind-merge`, `react-day-picker`, `cmdk`가 있는지.
- 6번: 컬럼 머리글마다 필터가 필요한지(엑셀 다운로드는 확정).
- 5절 시안 확인과 4절 토큰 값의 대비 측정.

## 10. 결정 기록 (확정 시 작성)

- 확정일: 2026-12-06 (관리자). 질문 4·6의 남은 확인은 해당 단계(3·4단계) 착수 조건으로 넘긴다.
- 질문별 결정:
  - 2026-12-06: 바탕은 무채색(질문 1). 판정 스캐터는 범례 값마다 색과 마커 모양을 함께 바꾼다(4.4절 추가).
  - 2026-12-06: 질문 2·3·5·7은 추천안대로 확정. 질문 4는 미러 확인, 질문 6은 필요 여부 확인 후 확정(9절 표).
  - 2026-12-06: 엑셀 다운로드 추가 확정(`excel-export-decision.md`). 컬럼 헤더 필터는 미정.
  - 2026-12-06: 문서 확정. 2단계(토큰) 반영: `styles.css`를 v2 토큰으로 다시 썼다. 옛 클래스(`.btn`, `.field`, `.surface`, `.data-table` 등)와 옛 변수 이름(`--card`, `--accent`)은 새 토큰 위에서 유지해 화면이 깨지지 않게 했다. 3단계(기본 부품)는 보류.
- 시안 확인 결과: 확인 완료(2026-12-06), 아래 시안 값 그대로 확정. 시안 화면은 미리보기 `#/__design` (`frontend/src/mocks/design/`). 값은 `design-v2.css` 한 곳에 있다.
- 확정 토큰 값(라이트·다크 대비 측정값 포함): 아래 **시안 측정값**(2026-12-06)으로 확정. 운영 값은 `frontend/src/styles.css`.
  - 4.1절 초안에서 바꾼 값 (측정에서 기준 미달이라 조정):

    | 토큰 | 초안 | 시안 값 | 이유 |
    |---|---|---|---|
    | `--border-strong` 라이트 | `#cfd4db` (카드 위 1.5:1) | `#8a939f` = gray-8 (3.1:1) | 입력 상자 경계는 WCAG 1.4.11 기준 3:1 이상 |
    | `--border-strong` 다크 | `#3a3f47` (1.6:1) | gray-8 `#636b75` (3.2:1) | 같은 이유 |
    | `--chart-2` 라이트 | `#e08a1e` (2.9:1) | `#c27012` (3.7:1) | 차트 색 3:1 미달 |
    | `--chart-5` / `--chart-6` | 자홍 / 올리브 | 겨자 `#a8861a` / 회청 `#5a6d91` | 4.3절 교체 후보 (빨강·초록 경계) |
    | `--success` | 청록(초안) | `#0e6e7e` / 다크 `#56bcd0` | OK 판정 색과 ΔE 16 → 33 (나란히 봐도 다른 색: ΔE 20 이상) |

  - 대비 측정(카드 위, 라이트 / 다크):
    - 본문 17.3 / 14.3
    - 보조 글자 5.7 / 7.2 (바탕 위)
    - 링크 11.3 / 8.2
    - 주요 버튼 글자 11.3 / 8.8
    - 상태 색 info 6.6 / 7.2, success 5.8 / 7.8, warning 5.4 / 7.9, danger 5.6 / 7.0
    - 차트 12색 모두 3:1 이상 (라이트 최저 3.4, 다크 최저 5.9)
- 판정 색 권장 값 표 (질문 5 확정. `_template/config.py` 기본값에 반영함, 기존 프로젝트는 담당자가 확인 후 변경):

  | 판정 | 라이트 `color` | 다크 `color_dark` | 카드 위 대비 (라이트 / 다크) | 헷갈리기 쉬운 상태 색과 차이 (라이트 / 다크) |
  |---|---|---|---|---|
  | OK·정상 | `#2f6b45` | `#8cc49c` | 6.2 / 8.6 | success와 ΔE 33 / 34 |
  | NG·불량 | `#8e2a44` | `#d97fb0` | 8.1 / 6.3 | danger와 ΔE 30 / 41 |
  | HOLD·보류 | `#5d5394` | `#ada4e0` | 6.6 / 7.5 | warning과 ΔE 88 / 83 |

  변경점 관리(`change_point`)의 NG `#9b2f2f`는 지금 `--danger`(v1)와 같은 값이라, 담당자에게 위 값으로 바꾸도록 안내가 필요하다.

## 11. 진행 현황 (2026-12-06)

| 단계 | 상태 | 한 일 / 남은 일 |
|---|---|---|
| 0. 기준선 | 완료 | lint·typecheck·test 통과 확인 |
| 1. 결정 | 완료 | 문서 확정 |
| 2. 토큰 | 완료 | `styles.css`를 v2 토큰으로 재작성. 글자 6단계(Tailwind `text-xs`~`text-2xl`을 v2 값으로), 모서리 6/8px, 그림자 2종, 밀도 변수 |
| 3. 기본 부품 | **일부 완료 / Radix 보류** | Radix가 필요 없는 부품만 `components/ui/`에 작성: `Skeleton`·`PageSkeleton`, `Spinner`, `EmptyState`, `Badge`. Button·Input·Select·Combobox·DatePicker·Dialog·AlertDialog·Popover·DropdownMenu·Tooltip·Tabs·Toast는 npm 미러 확인(질문 4) 후 |
| 4. 패턴 부품 | **일부 완료** | 아래 표 |
| 5. 페이지 이관 | **일부 완료** | 모든 페이지를 `PageContainer`로(폭·여백·섹션 간격 통일), "불러오는 중…" 문구 → Skeleton, 빈 결과 → EmptyState, 임의 글자 크기 `text-[…]` 0건, 고정 색 0건. 남은 것: 네이티브 `<select>`(7개 파일), `<input type=date>`(4개 파일), `window.confirm`(4개 파일 + MockBanner) → 3단계 부품이 필요 |
| 6. 정리 | **일부 완료** | 옛 변수 `--card`·`--accent`와 `bg-card`·`bg-accent` 사용처 삭제(→ `surface`, `primary-subtle`). `docs/design/README.md` 갱신. 옛 클래스(`.btn`, `.field`, `.surface`, `.data-table`)는 3단계 Button·Input·Card가 들어올 때 삭제. 판정 색 권장 값 담당자 공지는 관리자 할 일 |

4단계 상세:

| 부품 | 반영 | 남은 것 (Radix 필요) |
|---|---|---|
| AppLayout | 테마 3단(라이트·다크·시스템, OS 변경 따라감), 밀도 전환(`/api/preferences/global/density`), 새 토큰, `PageContainer` | 더보기 메뉴 → DropdownMenu |
| DataTable | 첫 조회 중 자리표시 행, 빈 결과 EmptyState(로딩과 구분), 선택 행 강조(primary-subtle + 왼쪽 선), 밀도 대응 | 컬럼 표시 메뉴 |
| FilterBar | 새 토큰 | Select·Combobox·DateRangePicker, 필터 칩 |
| StatTile | SummaryStats·관리자 KPI·대시보드 KPI를 `components/common/StatTile.tsx` 하나로 (숫자 `text-2xl`) | - |
| ChartCard | 그래프 자리표시(Skeleton), "데이터 없음" 상태, 스캐터 마커 모양(4.4절: `colorMap.symbolFor`, "모양 구분" 토글 = `/api/preferences/global/marker_shapes`, 테스트 `colorMap.test.ts`) | 최대화 버튼 → Dialog |
| JudgmentDialog | 결과 버튼에 result_code 색(선택 = 채움, 미선택 = 색 점 + 글자), 충돌 알림 warning 색, 다이얼로그 모서리·그림자 토큰 | Radix Dialog 포커스 가두기, 저장 안 됨 확인 → AlertDialog |
| ErrorState·StatusBadge·Badge | ErrorState = 아이콘 + 글자 + danger-subtle 면. 다크 판단을 `lib/theme.ts`의 `useIsDark()` 하나로 | - |

함께 고친 것: `.overline` 클래스가 Tailwind의 `overline`(글자 위 선) 유틸리티와 이름이 같아 모든 작은 라벨 위에 선이 그려지던 문제.
측정하지 않은 것: 8절의 팝업 성능(마커 모양 추가 전후)과 키보드만으로 판정까지 가는 흐름은 아직 재지 않았다.
