"""기존(임시) 웹에서 내려받은 샘플 CSV/엑셀로 대시보드 메뉴의 schemas_source.py 초안을 만든다.

    # 지표가 컬럼으로 펼쳐진 표(넓은 형식): 일자, 설비, 비용, 수량 ...
    python scripts/infer_schema.py 비용.csv --date 일자 --dims 설비 --metric-cols 비용,수량
    # 이미 long 형식(일자, 설비, 지표, 값)이면
    python scripts/infer_schema.py cpk.csv --date 일자 --dims 설비 --metric 지표 --value 값

- 출력(화면)을 schemas_source.py에 붙여 넣고 다듬는다 (단위, 묶는 방법 sum/mean).
- 샘플 파일은 사내 PC에만 두고 저장소에 넣지 않는다. 이 스크립트도 실제 값을 출력하지 않는다:
  묶음 기준 컬럼의 choices는 가짜 데이터용 값(A, B, C …)으로 쓰고, 실제 값 개수만 주석으로 남긴다.
  (지표 이름은 컬럼 이름이나 지표 컬럼 값이라 그대로 출력한다)
- 넓은 형식이면 queries/data.sql에 붙일 long 형식 변환 UNION ALL 예시를 같이 출력한다.
"""

import argparse
import re
import sys
from pathlib import Path

import pandas as pd


def load(path: Path) -> pd.DataFrame:
    if path.suffix.lower() in (".xlsx", ".xls"):
        try:
            return pd.read_excel(path)
        except ImportError:
            sys.exit("엑셀을 읽으려면 openpyxl이 필요합니다. CSV로 저장해서 다시 실행해 주세요.")
    for enc in ("utf-8-sig", "cp949"):  # 사내 엑셀 CSV는 cp949인 경우가 많다
        try:
            return pd.read_csv(path, encoding=enc)
        except UnicodeDecodeError:
            continue
    sys.exit("CSV 인코딩을 읽을 수 없습니다 (utf-8, cp949 시도).")


def snake(name: str, fallback: str, taken: list[str]) -> str:
    """영문 snake_case 이름. 한글처럼 바꿀 수 없는 이름은 fallback (LABELS에 원래 이름이 남는다)."""
    s = re.sub(r"[^0-9a-zA-Z]+", "_", name).strip("_").lower()
    if not re.fullmatch(r"[a-z][a-z0-9_]*", s):
        s = fallback if not s else f"c_{s}"
    base, n = s, 2
    while s in taken:
        s, n = f"{base}_{n}", n + 1
    return s


def num_range(values: pd.Series) -> tuple[float, float]:
    v = pd.to_numeric(values, errors="coerce").dropna()
    return (round(float(v.min()), 4), round(float(v.max()), 4)) if len(v) else (0.0, 100.0)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("file", type=Path)
    ap.add_argument("--date", required=True, help="일자 컬럼")
    ap.add_argument("--dims", required=True, help="묶음 기준 컬럼 (쉼표로 여러 개, 첫 번째가 범례·요약표 행)")
    ap.add_argument("--metric-cols", default="", help="넓은 형식: 지표 컬럼들 (쉼표)")
    ap.add_argument("--metric", default="", help="long 형식: 지표 이름 컬럼")
    ap.add_argument("--value", default="", help="long 형식: 값 컬럼")
    a = ap.parse_args()
    if bool(a.metric_cols) == bool(a.metric and a.value):
        sys.exit("--metric-cols(넓은 형식) 또는 --metric과 --value(long 형식) 중 하나를 주세요.")

    df = load(a.file)
    cols = [str(c) for c in df.columns]
    split = lambda s: [x.strip() for x in s.split(",") if x.strip()]  # noqa: E731
    dims, metric_cols = split(a.dims), split(a.metric_cols)
    wanted = [a.date, *dims, *metric_cols, *([a.metric, a.value] if a.metric else [])]
    missing = [c for c in wanted if c not in cols]
    if missing:
        sys.exit(f"파일에 없는 컬럼: {missing}\n있는 컬럼: {cols}")

    taken: list[str] = []
    new: dict[str, str] = {}
    for c, fallback in [(a.date, "date"), *[(d, f"dim_{i}") for i, d in enumerate(dims, 1)]]:
        new[c] = "date" if c == a.date else snake(c, fallback, taken)
        taken.append(new[c])
    date_ok = pd.to_datetime(df[a.date], errors="coerce").notna().mean()

    if metric_cols:
        metrics = metric_cols
        values = pd.concat([df[m] for m in metric_cols])
    else:
        metrics = [str(m) for m in df[a.metric].dropna().unique()]
        values = df[a.value]
    lo, hi = num_range(values)

    print(f"# {a.file.name}: {len(df)}행 × {len(cols)}열 (아래를 schemas_source.py에 붙여 넣고 다듬는다)")
    if date_ok < 0.9:
        print(f"# 주의: '{a.date}' 컬럼의 {1 - date_ok:.0%}가 날짜로 읽히지 않는다")
    print(f'\nDATE_COLUMN = "{new[a.date]}"')
    print(f"DIMENSIONS = {[new[d] for d in dims]!r}")
    print("DIGITS = 1\n")
    print("# (지표 이름, 단위, 묶는 방법 sum|mean) — 단위와 묶는 방법을 채운다")
    print("METRICS: list[tuple[str, str, str]] = [")
    for m in metrics:
        print(f'    ("{m}", "", "mean"),')
    print("]\n\nDATA = [")
    print(f'    SourceColumn("{new[a.date]}", "date"),')
    for d in dims:
        n = int(df[d].nunique())
        fake = ", ".join(repr(chr(65 + i)) for i in range(min(n, 6)))
        print(f'    SourceColumn("{new[d]}", "category", choices=[{fake}]),  # 실제 값 {n}종 (가짜 데이터용 값으로 바꿔 둠)')
    print('    SourceColumn("metric", "category", choices=[m for m, _, _ in METRICS]),')
    print(f'    SourceColumn("value", "float", nullable=True, low={lo}, high={hi}),')
    print("]\n\nLABELS = {")
    for o, n in new.items():
        print(f'    "{n}": "{o}",')
    print("}")

    def col(o: str) -> str:  # 원래 이름을 StarRocks 식별자로 감싸고 schemas_source 이름으로 AS
        return f"`{o}` AS {new[o]}"

    base = ", ".join(col(c) for c in [a.date, *dims])
    where = f"WHERE `{a.date}` >= :from AND `{a.date}` < :to"
    print("\n-- queries/data.sql 예시 (원본 테이블 이름을 채운다). 화면에 보여 줄 글자일 뿐 실행하지 않는다")
    if metric_cols:
        print("\nUNION ALL\n".join(
            f"SELECT {base}, '{m}' AS metric, `{m}` AS value FROM 원본 {where}" for m in metric_cols))  # noqa: S608
    else:
        print(f"SELECT {base}, `{a.metric}` AS metric, `{a.value}` AS value FROM 원본 {where}")  # noqa: S608


if __name__ == "__main__":
    main()
