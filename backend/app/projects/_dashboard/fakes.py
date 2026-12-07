# 템플릿: make new-project name=xxx kind=dashboard 로 복사해서 쓴다. __project__ / __Project Name__ 이 자동 치환된다.
"""가짜 데이터 (USE_FAKE_CONNECTORS=true일 때, UI 미리보기). 실제 데이터는 저장소에 넣지 않는다.

schemas_source.py 정의만 보고 만들므로, 컬럼을 바꿔도 보통 이 파일은 고치지 않아도 된다.
FAKE_QUERIES의 키는 queries/*.sql 파일 이름과 같아야 한다.
"""

import itertools
import zlib
from datetime import date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd

from app.core.source_schema import fake_frame
from app.projects.__project__ import schemas_source as src

DAYS = 90


def _choices(name: str) -> list[str]:
    col = next(c for c in src.DATA if c.name == name)
    return col.choices or [f"{name.upper()}{i}" for i in range(1, 5)]


def _data(params: dict[str, Any]) -> pd.DataFrame:
    today = datetime.now(ZoneInfo("Asia/Seoul")).date()
    days = [today - timedelta(days=i) for i in range(DAYS)][::-1]
    dims = [_choices(d) for d in src.DIMENSIONS]
    grid = list(itertools.product(days, *dims, [m for m, _, _ in src.METRICS]))
    n = len(grid)
    df = fake_frame(src.DATA, n, seed=zlib.crc32(b"__project__"), overrides={
        src.DATE_COLUMN: [g[0] for g in grid],
        **{d: [g[1 + i] for g in grid] for i, d in enumerate(src.DIMENSIONS)},
        "metric": [g[-1] for g in grid],
    })
    # 지표·묶음마다 수준이 다르고 날마다 조금씩 흔들리게 (화면에서 추이가 보이도록)
    rng = np.random.default_rng(zlib.crc32(b"__project__/trend"))
    level = {key: rng.uniform(20, 80) for key in itertools.product(*dims, [m for m, _, _ in src.METRICS])}
    t = np.array([(g[0] - days[0]).days for g in grid])
    base = np.array([level[g[1:]] for g in grid])
    df["value"] = np.round(base + 5 * np.sin(t / 7) + rng.normal(0, 3, n), 2)
    df.loc[rng.random(n) < 0.01, "value"] = np.nan  # 누락
    d_from: date | None = params.get("from")
    d_to: date | None = params.get("to")
    keep = [(d_from is None or d >= d_from) and (d_to is None or d < d_to) for d in df[src.DATE_COLUMN]]
    return df[keep].reset_index(drop=True)


FAKE_QUERIES = {
    "data": _data,
}
