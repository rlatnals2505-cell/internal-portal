# 템플릿: make new-project name=xxx kind=dashboard 로 복사해서 쓴다. __project__ / __Project Name__ 이 자동 치환된다.
"""__Project Name__ 프로젝트 선언 (대시보드형: 판정 없이 지표를 보여 준다).

범례 기준은 schemas_source.py에서 가져온다. 보통 이 파일은 필터와 갱신 주기만 고친다.
"""

from app.core.project import Filter, Project
from app.projects.__project__ import schemas_source as src

project = Project(
    code="__project__",
    name="__Project Name__",
    category="__Category__",
    kind="dashboard",
    refresh_mode="daily",  # 하루 한 번 집계면 "daily", 수시로 바뀌면 "realtime" + 짧은 cache_ttl_sec
    cache_ttl_sec=3600,
    filters=[
        Filter("period", "기간", "date_range", server=True, default_days=30),
    ],
    color_by=src.DIMENSIONS,
    color_by_labels={c: src.LABELS.get(c, c) for c in src.DIMENSIONS},
    default_color_by=src.DIMENSIONS[0],
    jobs=[],
)
