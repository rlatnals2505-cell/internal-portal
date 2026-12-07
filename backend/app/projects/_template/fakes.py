"""가짜 데이터 (USE_FAKE_CONNECTORS=true일 때 사용). 실제 데이터는 저장소에 넣지 않는다.

FAKE_QUERIES의 키는 queries/*.sql 파일 이름과 같아야 한다.
까다로운 경우도 포함한다: 빈 값, 이상치, 점이 가장 많은 항목(LOT=A0001, 성능 검증용).
"""

import zlib
from datetime import UTC, datetime, timedelta
from typing import Any

import numpy as np
import pandas as pd

from app.core.source_schema import fake_frame
from app.projects.__project__ import schemas_source as src

N_ITEMS = 100
MAX_POINTS = 5000  # 성능 검증용 최대 점 수
NORMAL_POINTS = 1200


def _items(params: dict[str, Any]) -> pd.DataFrame:
    df = fake_frame(src.ITEMS, N_ITEMS, seed=42)
    df["lot"] = [f"A{(i // 4) + 1:04d}" for i in range(N_ITEMS)]
    df["wafer"] = [(i % 4) + 1 for i in range(N_ITEMS)]
    df["yield_pct"] = df["yield_pct"].clip(0, 100)
    df.loc[7, "yield_pct"] = 41.5  # 이상치
    df.loc[11, "recipe"] = None  # 빈 값
    now = datetime.now(UTC)
    df["measured_at"] = [now - timedelta(hours=6 * i) for i in range(N_ITEMS)]
    return df


def _item_detail(params: dict[str, Any]) -> pd.DataFrame:
    lot, wafer = str(params["lot"]), int(params["wafer"])
    n = MAX_POINTS if lot == "A0001" and wafer == 1 else NORMAL_POINTS
    seed = zlib.crc32(f"{lot}|{wafer}".encode())  # 실행마다 같은 값
    df = fake_frame(src.DETAIL, n, seed=seed)
    rng = np.random.default_rng(seed)
    for i in range(1, src.N_PARAMS + 1):  # ref_value와 상관관계가 보이도록
        df[f"p{i:02d}"] = df["ref_value"] * rng.uniform(0.5, 1.5) + rng.normal(0, 1, n)
    return df


def _source_ready(params: dict[str, Any]) -> pd.DataFrame:
    return pd.DataFrame({"max_ts": [datetime.now(UTC)]})


FAKE_QUERIES = {
    "items": _items,
    "item_detail": _item_detail,
    "source_ready": _source_ready,
}
