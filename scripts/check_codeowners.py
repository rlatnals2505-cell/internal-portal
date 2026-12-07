"""GitLab 무료 버전용 담당자 검사 (Premium이면 Code owner approval 설정으로 대체).

--registry-sync : 백엔드 프로젝트 code와 frontend registry.ts code가 일치하는지
--mr <iid>      : MR 변경 파일의 CODEOWNERS 담당자가 승인했는지 (TODO: GitLab API 토큰으로 구현)
"""

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def registry_sync() -> int:
    be = {p.name for p in (ROOT / "backend/app/projects").iterdir() if p.is_dir() and not p.name.startswith(("_", "."))}
    reg = (ROOT / "frontend/src/projects/registry.ts").read_text(encoding="utf-8")
    # { code: "x", ... } 또는 dashboardMenu("x", ...) 형식
    fe = set(re.findall(r'code:\s*"([a-z0-9_]+)"', reg))
    fe |= set(re.findall(r'\bdashboardMenu\(\s*"([a-z0-9_]+)"', reg))
    missing_fe, missing_be = be - fe, fe - be
    if missing_fe or missing_be:
        print(f"registry 불일치: 프론트 미등록={sorted(missing_fe)}, 백엔드 없음={sorted(missing_be)}")
        return 1
    print(f"registry 일치: {sorted(be)}")
    return 0


def check_mr(iid: str) -> int:
    # TODO: GitLab API로 MR 변경 파일 목록과 승인자 조회 → CODEOWNERS 규칙과 비교
    #   GET /projects/:id/merge_requests/:iid/changes, GET /projects/:id/merge_requests/:iid/approvals
    print(f"MR {iid}: CODEOWNERS 승인 검사 TODO (GitLab 에디션 확인 후 구현)")
    return 0


if __name__ == "__main__":
    if "--registry-sync" in sys.argv:
        sys.exit(registry_sync())
    if "--mr" in sys.argv:
        sys.exit(check_mr(sys.argv[sys.argv.index("--mr") + 1]))
    sys.exit(__doc__)
