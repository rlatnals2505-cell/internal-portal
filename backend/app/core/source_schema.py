"""원본 컬럼 정의. 커넥터 응답 검증과 가짜 데이터 생성이 같은 정의를 쓴다.

원본 컬럼이 바뀌면 프로젝트의 schemas_source.py 한 곳만 고친다.
"""

from dataclasses import dataclass, field
from typing import Literal

import numpy as np
import pandas as pd

from app.core.errors import AppError, ErrorCode

Kind = Literal["str", "int", "float", "date", "datetime", "category"]


@dataclass(frozen=True)
class SourceColumn:
    name: str
    kind: Kind
    nullable: bool = False
    low: float | None = None  # 가짜 데이터 값 범위
    high: float | None = None
    choices: list[str] = field(default_factory=list)  # category 값 목록
    pattern: str | None = None  # 가짜 str 형식, 예: "A{:04d}"


def conform(df: pd.DataFrame, columns: list[SourceColumn], source: str) -> pd.DataFrame:
    """필수 컬럼 확인 + 타입 변환. 원본 스키마가 바뀌면 바로 에러로 드러나게 한다."""
    missing = [c.name for c in columns if c.name not in df.columns]
    if missing:
        raise AppError(ErrorCode.UPSTREAM_ERROR, "원본 데이터 형식이 바뀌었습니다.",
                       {"source": source, "missing_columns": missing})
    out = df.copy()
    for c in columns:
        s = out[c.name]
        if c.kind == "str":
            out[c.name] = s.astype("string")
        elif c.kind == "category":
            out[c.name] = s.astype("string").astype("category")
        elif c.kind == "int":
            out[c.name] = pd.to_numeric(s, errors="coerce").astype("Int64")
        elif c.kind == "float":
            out[c.name] = pd.to_numeric(s, errors="coerce").astype("float64")
        elif c.kind == "date":
            out[c.name] = pd.to_datetime(s, errors="coerce").dt.date
        elif c.kind == "datetime":
            out[c.name] = pd.to_datetime(s, errors="coerce", utc=True)
    return out


def fake_frame(columns: list[SourceColumn], n: int, seed: int, overrides: dict | None = None) -> pd.DataFrame:
    """정의대로 가짜 데이터를 만든다. 같은 seed면 항상 같은 데이터."""
    rng = np.random.default_rng(seed)
    data: dict[str, object] = {}
    for c in columns:
        if overrides and c.name in overrides:
            data[c.name] = overrides[c.name]
            continue
        if c.kind == "category":
            data[c.name] = rng.choice(c.choices or ["A", "B", "C"], size=n)
        elif c.kind == "str":
            fmt = c.pattern or (c.name.upper() + "{:05d}")
            data[c.name] = [fmt.format(int(i)) for i in rng.integers(0, 99999, size=n)]
        elif c.kind == "int":
            data[c.name] = rng.integers(int(c.low or 0), int(c.high or 100), size=n)
        elif c.kind == "float":
            data[c.name] = rng.normal(((c.low or 0) + (c.high or 1)) / 2, ((c.high or 1) - (c.low or 0)) / 6, size=n)
        elif c.kind in ("date", "datetime"):
            base = pd.Timestamp("2026-10-01", tz="UTC")
            data[c.name] = base + pd.to_timedelta(rng.integers(0, 60 * 24, size=n), unit="h")
    return pd.DataFrame(data)
