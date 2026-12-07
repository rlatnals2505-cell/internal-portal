"""새 프로젝트 생성.

    python3 scripts/new_project.py spc_monitor
    python3 scripts/new_project.py idx_oee --label OEE --category "지수 관리" --kind dashboard

- --kind judgment(기본): 판정형. 예시 프로젝트 전체(_template = Lot/Wafer 단위 Die 스캐터 30개 + 일 배치)
  리스트 → 팝업 → 판정, 판정 이력
- --kind dashboard: 대시보드형(판정 없음). _dashboard = 컬럼 정의(schemas_source.py) 하나만 고치면
  KPI·그래프·요약표·가짜 데이터·테스트가 따라오는 뼈대
- backend/app/projects/<template> → backend/app/projects/<name>
- frontend/src/projects/<template> → frontend/src/projects/<route>  (route = name의 _를 -로)
- pyproject.toml import-linter 계약에 프로젝트 추가
- CODEOWNERS와 frontend registry.ts 등록은 관리자 MR로 진행 (안내만 출력)
"""

import argparse
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TEMPLATE = {"judgment": "_template", "dashboard": "_dashboard"}
PAGE = {"judgment": "Judge", "dashboard": "Dashboard"}


def main() -> None:
    ap = argparse.ArgumentParser(description="새 프로젝트 생성")
    ap.add_argument("name", help="소문자_이름 (예: spc_monitor)")
    ap.add_argument("--label", help="화면 이름 (기본: 이름을 단어별 대문자로)")
    ap.add_argument("--category", default="TODO", help="메뉴 묶음 이름 (예: 지수 관리). 상단바에 묶음으로 나온다")
    ap.add_argument("--kind", default="judgment", choices=list(TEMPLATE), help="judgment: 판정형, dashboard: 대시보드형")
    args = ap.parse_args()
    if not re.fullmatch(r"[a-z][a-z0-9_]{2,30}", args.name):
        sys.exit("이름은 소문자로 시작하는 영문 소문자·숫자·_ 3~31자입니다 (예: spc_monitor)")
    name = args.name
    route = name.replace("_", "-")
    title = args.label or " ".join(w.capitalize() for w in name.split("_"))
    category = args.category
    template = TEMPLATE[args.kind]

    be_src, be_dst = ROOT / f"backend/app/projects/{template}", ROOT / f"backend/app/projects/{name}"
    fe_src, fe_dst = ROOT / f"frontend/src/projects/{template}", ROOT / f"frontend/src/projects/{route}"
    for dst in (be_dst, fe_dst):
        if dst.exists():
            sys.exit(f"이미 있습니다: {dst}")
    shutil.copytree(be_src, be_dst, ignore=shutil.ignore_patterns("__pycache__"))
    shutil.copytree(fe_src, fe_dst)
    for f in [*be_dst.rglob("*"), *fe_dst.rglob("*")]:
        if f.is_file():
            text = f.read_text(encoding="utf-8")
            # 템플릿 안내 줄은 치환 전에 지운다 (치환 뒤에는 글자가 달라져 찾을 수 없다)
            text = re.sub(r"^(#|//) 템플릿: .*\n", "", text, flags=re.MULTILINE)
            text = text.replace("__project__", name).replace("__route__", route).replace("__Project Name__", title)
            text = text.replace("__Category__", category)
            f.write_text(text, encoding="utf-8", newline="\n")  # Windows에서도 LF 유지

    py = ROOT / "backend/pyproject.toml"
    t = py.read_text(encoding="utf-8")
    if f'"app.projects.{name}"' not in t:  # 지웠다가 다시 만드는 경우 두 번 넣지 않는다
        add = lambda m: f'{m.group(1)}{m.group(2)}, "app.projects.{name}"]'  # noqa: E731
        t = re.sub(r'(modules = \[)([^\]]*)\]', add, t, count=1)
        t = re.sub(r'(forbidden_modules = \[)([^\]]*)\]', add, t, count=1)
        py.write_text(t, encoding="utf-8", newline="\n")

    page = f'lazy(() => import("@/projects/{route}/{PAGE[args.kind]}"))'
    if args.kind == "dashboard":
        snippet = f'dashboardMenu("{name}", "{title}", "{category}", {page}),'
    else:
        snippet = (f'{{ code: "{name}", route: "{route}", label: "{title}", category: "{category}",\n'
                   f'     tabs: [{{ path: "judge", label: "판정 대상", page: {page} }}] }},')
    print(f"""생성 완료 ({args.kind}): {be_dst.relative_to(ROOT)}, {fe_dst.relative_to(ROOT)}

다음 단계
1. schemas_source.py, queries/*.sql, service.py, config.py 를 프로젝트에 맞게 수정 (docs/porting-guide.md)
2. CLAUDE.md 에 프로젝트 요구사항 작성
3. make test 통과 확인
4. 관리자에게 MR로 요청: frontend/src/projects/registry.ts 등록 + .gitlab/CODEOWNERS 담당자 추가
   registry.ts 예 (같은 메뉴 묶음끼리 모아 둔다):
   {snippet}
""")


if __name__ == "__main__":
    main()
