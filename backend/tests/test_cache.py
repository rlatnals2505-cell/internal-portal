"""메모리 캐시는 최대 개수를 넘지 않는다."""

import time

import pandas as pd

from app.core import cache


def test_memory_cache_is_bounded() -> None:
    cache.clear_memory_cache()
    now = time.time()
    try:
        for i in range(5):
            cache._remember(f"k{i}", now + 100 + i, pd.DataFrame({"x": [i]}), max_entries=3)
        assert set(cache._mem) == {"k2", "k3", "k4"}  # 만료가 가장 이른 것부터 버린다
        cache._remember("k5", now - 1, pd.DataFrame(), max_entries=3)  # 이미 만료된 항목이 먼저 빠진다
        assert set(cache._mem) == {"k2", "k3", "k4"}
    finally:
        cache.clear_memory_cache()
