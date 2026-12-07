"""UI 미리보기(mock 모드)용 가짜 데이터를 백엔드 fakes.py에서 뽑아 프론트로 내보낸다.

    cd backend && python ../scripts/export_mock.py

- 백엔드 서비스 함수(list_items, item_detail)를 가짜 커넥터로 그대로 실행하므로 응답 모양이 실제 API와 같다.
- 결과: frontend/src/mocks/data/<project>/bundle.json (meta + 목록), detail_<n>.json (상세 표본 몇 개)
  대시보드형 프로젝트는 bundle.json에 기본 기간의 대시보드(load_data → build_dashboard) 하나만 넣는다.
- 상세는 표본 DETAIL_SAMPLES개만 내보내고, 나머지 항목은 mock 서버가 표본을 돌려 쓴다 (용량 절약).
- 실제 데이터는 절대 넣지 않는다: 이 스크립트는 USE_FAKE_CONNECTORS=true에서만 동작한다.
"""

import asyncio
import importlib
import json
import math
import os
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

os.environ["USE_FAKE_CONNECTORS"] = "true"
os.environ.setdefault("ENV", "local")
os.environ.setdefault("ENABLE_LOCAL_LOGIN", "true")

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from app.connectors import get_connectors  # noqa: E402
from app.core.api import _records, project_meta  # noqa: E402
from app.core.config import get_settings  # noqa: E402
from app.core.project import DEFAULT_STAGE, ProjectContext, discover_projects  # noqa: E402

OUT = ROOT / "frontend/src/mocks/data"
DETAIL_SAMPLES = 8


def _round(v: Any) -> Any:
    """소수는 유효숫자 5자리로 줄인다 (JSON 용량 절약, 화면 표시에는 충분)."""
    if isinstance(v, float):
        if math.isnan(v) or math.isinf(v):
            return None
        return float(f"{v:.5g}")
    if isinstance(v, list):
        return [_round(x) for x in v]
    if isinstance(v, dict):
        return {k: _round(x) for k, x in v.items()}
    return v


def _write(path: Path, obj: Any) -> None:
    path.write_text(json.dumps(_round(obj), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def _pick_samples(rows: list[dict[str, Any]], key_fields: list[str], match: list[str],
                  limit: int = DETAIL_SAMPLES) -> list[str]:
    """상세 표본 고르기: 첫 행(가짜 데이터의 성능 확인용 큰 항목) + match 컬럼(예: 영향공정) 값마다 한 행씩.
    match 컬럼이 여러 개면 값 조합마다 한 행씩 먼저 고른다 (예: 영향공정 × 자동판정).
    match가 없으면 값 종류가 적은 글자 컬럼을 쓴다. mock 서버는 항목마다 match 값이 같은 표본을 돌려 쓴다."""
    keys = [r["target_key"] for r in rows[:2]]
    if len(match) > 1:
        seen = {tuple(r.get(c) for c in match) for r in rows if r["target_key"] in keys}
        for r in rows:
            combo = tuple(r.get(c) for c in match)
            if combo not in seen and len(keys) < limit:
                seen.add(combo)
                keys.append(r["target_key"])
    cols = match or [c for c in (rows[0].keys() if rows else []) if c not in key_fields and c != "target_key"
                     and all(isinstance(r.get(c), str | None) for r in rows)]
    for c in cols:
        values = {r.get(c) for r in rows}
        if len(values) > limit:
            continue
        for v in sorted(values, key=str):
            hit = next(r["target_key"] for r in rows if r.get(c) == v)
            if hit not in keys and len(keys) < limit:
                keys.append(hit)
    for r in rows:  # 모자라면 앞쪽 행으로 채운다
        if len(keys) >= limit:
            break
        if r["target_key"] not in keys:
            keys.append(r["target_key"])
    return keys


def _clean_dir(code: str) -> Path:
    out = OUT / code
    out.mkdir(parents=True, exist_ok=True)
    for old in out.glob("*.json"):  # 폴더는 두고 파일만 지운다 (Windows에서 폴더 잠김 방지)
        old.unlink()
    return out


async def export_dashboard(code: str, module: Any) -> None:
    p = module.project
    ctx = ProjectContext(project=p, connectors=get_connectors(), user_emp_no="mock")
    df = await module.load_data(ctx, {})
    dash = module.build_dashboard(df, {})
    if dash.data_as_of is None and df.attrs.get("data_as_of"):
        dash.data_as_of = datetime.fromisoformat(df.attrs["data_as_of"])
    out = _clean_dir(code)
    meta = await project_meta(code)
    _write(out / "bundle.json", {
        "exported_at": datetime.now(UTC).isoformat(),
        "data_as_of": dash.data_as_of.isoformat() if dash.data_as_of else None,
        "category": p.category,
        "jobs": [{"job": j.name, "cron": j.cron} for j in p.jobs],
        "meta": meta.model_dump(mode="json"),
        "rows": [],
        "detail_samples": [],
        "dashboard": dash.model_dump(mode="json"),
    })
    size = sum(f.stat().st_size for f in out.iterdir()) // 1024
    print(f"{code}: 대시보드 (원본 {len(df)}행, 그래프 {len(dash.charts)}개), {size} KB → {out.relative_to(ROOT)}")


async def export(code: str, module: Any) -> None:
    p = module.project
    if p.kind == "dashboard":
        await export_dashboard(code, module)
        return
    fakes = importlib.import_module(f"app.projects.{code}.fakes")
    out = _clean_dir(code)

    async def stage_bundle(stage: str, prefix: str, match: list[str]) -> tuple[Any, dict[str, Any]]:
        """단계 하나의 목록(그 단계 기본 기간) + 상세 표본. 상세 파일 이름: detail_{prefix}{i}.json"""
        view = p.stage_view(stage)
        ctx = ProjectContext(project=view, connectors=get_connectors(), user_emp_no="mock", stage=stage)
        days = next((f.default_days for f in view.filters if f.kind == "date_range" and f.default_days), None)
        today = datetime.now(UTC).date()
        to = today + timedelta(days=1)
        filters = {"from": (to - timedelta(days=days)).isoformat(), "to": to.isoformat()} if days else {}
        df = await module.list_items(ctx, filters)
        as_of = df.attrs.get("data_as_of")
        df = df.copy()
        df["target_key"] = [p.stage_key(r, stage) for r in df[p.target_key_fields].to_dict("records")]
        rows = _records(df)
        limit = int(getattr(fakes, "MOCK_DETAIL_SAMPLES", DETAIL_SAMPLES))
        if stage != DEFAULT_STAGE:
            limit = int(getattr(fakes, "MOCK_STAGE_DETAIL_SAMPLES", limit))
        keys = _pick_samples(rows, p.target_key_fields, match, limit)
        for i, key in enumerate(keys):
            detail = await module.item_detail(ctx, key)
            _write(out / f"detail_{prefix}{i}.json", detail.model_dump(mode="json"))
        return as_of, {"rows": rows, "detail_samples": keys, "sample_match": match}

    # 프로젝트 fakes.py의 MOCK_SAMPLE_MATCH: 상세 모양을 정하는 리스트 컬럼 (예: 영향공정 → 계측 항목이 달라짐)
    # 판정 단계가 있으면 MOCK_SAMPLE_MATCH_STAGES[단계]로 단계마다 따로 고른다
    match = list(getattr(fakes, "MOCK_SAMPLE_MATCH", []))
    data_as_of, main = await stage_bundle(DEFAULT_STAGE, "", match)
    rows, samples = main["rows"], main["detail_samples"]
    stage_match = getattr(fakes, "MOCK_SAMPLE_MATCH_STAGES", {})
    stages = {st.code: (await stage_bundle(st.code, f"{st.code}_", list(stage_match.get(st.code, match))))[1]
              for st in p.stages}

    meta = await project_meta(code)  # 엔드포인트 함수 재사용 (user는 쓰지 않는다)
    _write(out / "bundle.json", {
        "exported_at": datetime.now(UTC).isoformat(),
        "data_as_of": data_as_of.isoformat() if hasattr(data_as_of, "isoformat") else data_as_of,
        "category": p.category,
        "jobs": [{"job": j.name, "cron": j.cron} for j in p.jobs],
        "meta": meta.model_dump(mode="json"),
        "rows": rows,
        "detail_samples": samples,
        "sample_match": match,
        **({"stages": stages} if stages else {}),
    })
    size = sum(f.stat().st_size for f in out.iterdir()) // 1024
    extra = "".join(f", {k} 단계 {len(v['rows'])}행" for k, v in stages.items())
    print(f"{code}: 목록 {len(rows)}행, 상세 표본 {len(samples)}개{extra}, {size} KB → {out.relative_to(ROOT)}")


async def main() -> None:
    if not get_settings().use_fake_connectors:
        sys.exit("USE_FAKE_CONNECTORS=true에서만 실행합니다.")
    for code, module in discover_projects().items():
        await export(code, module)


if __name__ == "__main__":
    asyncio.run(main())
