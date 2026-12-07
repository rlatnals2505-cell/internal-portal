"""판정 목록 엑셀 내보내기 (docs/decisions/excel-export-decision.md).

API 라우터(core/api.py)가 목록 조회와 같은 행을 가져온 뒤, 이 모듈이
  1) 화면(FilterBar.useClientFilter, DataTable 정렬)과 같은 규칙으로 좁히고 정렬하고
  2) .xlsx 파일을 만든다.
DB·커넥터를 모르는 순수 함수라 단위 테스트로 화면과의 일치를 검사한다.
"""

import io
import re
from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta, timezone
from typing import Any
from urllib.parse import quote

import pandas as pd
from openpyxl import Workbook
from openpyxl.styles import Font
from openpyxl.utils import get_column_letter

from app.core.errors import AppError, ErrorCode
from app.core.project import Project
from app.core.schemas import ColumnSpec

MAX_ROWS = 10_000
KST = timezone(timedelta(hours=9), "KST")  # 한국은 서머타임이 없어 고정 오프셋으로 충분하다
XLSX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

# 화면 DataTable이 meta 컬럼 뒤에 붙이는 판정 컬럼 (id는 DataTable.tsx와 같다)
JUDGMENT_COLUMNS: dict[str, str] = {"_judgment": "판정", "_judged_by": "판정자"}
STATUS_ALL, STATUS_UNJUDGED = "all", "unjudged"

_FORMULA_START = ("=", "+", "-", "@", "\t", "\r", "\n")
_DIGITS = re.compile(r"(\d+)")


@dataclass
class ExportQuery:
    """화면 URL 검색 파라미터와 같은 이름·의미"""

    status: str = STATUS_UNJUDGED
    q: str = ""
    sort: str | None = None  # 컬럼 이름 (앞의 '-'는 desc로 옮긴다)
    desc: bool = False
    columns: list[str] = field(default_factory=list)
    narrow: dict[str, list[str]] = field(default_factory=dict)  # 좁히기 필터(server=False, multi_select)

    def describe(self) -> dict[str, Any]:
        """감사 로그·조건 시트에 남길 값"""
        out: dict[str, Any] = {"status": self.status}
        if self.q:
            out["q"] = self.q
        if self.sort:
            out["sort"] = f"{'-' if self.desc else ''}{self.sort}"
        out.update({k: ",".join(v) for k, v in self.narrow.items()})
        return out


def exportable_columns(project: Project) -> dict[str, str]:
    """내보낼 수 있는 컬럼 이름 → 머리글. 이 목록이 sort·columns의 허용 목록이다."""
    cols = {c.name: c.label for c in project.columns if c.exportable}
    return {**cols, **JUDGMENT_COLUMNS}


def parse_query(project: Project, params: Mapping[str, str]) -> ExportQuery:
    """요청 값 검사. 허용 목록 밖의 sort·columns·status는 거절한다 (값을 SQL에 쓰지는 않지만 화면과 같은 범위만 받는다)."""
    allowed = exportable_columns(project)
    codes = {rc.code for rc in project.result_codes}

    status = params.get("status") or STATUS_UNJUDGED
    if status not in {STATUS_ALL, STATUS_UNJUDGED, *codes}:
        raise AppError(ErrorCode.VALIDATION_ERROR, "판정 상태 값을 확인해 주세요.")

    sort, desc = params.get("sort") or None, False
    if sort:
        desc, sort = sort.startswith("-"), sort.lstrip("-")
        if sort not in allowed:
            raise AppError(ErrorCode.VALIDATION_ERROR, "정렬할 수 없는 컬럼입니다.")

    raw_cols = [c for c in (params.get("columns") or "").split(",") if c]
    if any(c not in allowed for c in raw_cols):
        raise AppError(ErrorCode.VALIDATION_ERROR, "내보낼 수 없는 컬럼이 있습니다.")
    columns = list(dict.fromkeys(raw_cols)) or list(allowed)

    narrow = {}
    for f in project.filters:
        if not f.server and f.kind == "multi_select" and params.get(f.name):
            narrow[f.name] = [v for v in params[f.name].split(",") if v]
    return ExportQuery(status=status, q=(params.get("q") or "").strip(), sort=sort, desc=desc, columns=columns,
                       narrow=narrow)


# ---------------------------------------------------------------- 화면과 같은 좁히기·정렬
def js_str(v: Any) -> str:
    """JS의 String(v ?? "")과 같은 글자. 검색·좁히기 비교가 화면과 어긋나지 않게 한다."""
    if v is None:
        return ""
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v)


def filter_rows(rows: list[dict[str, Any]], query: ExportQuery) -> list[dict[str, Any]]:
    """FilterBar.tsx useClientFilter와 같은 규칙"""
    q = query.q.lower()
    out = []
    for r in rows:
        j = r.get("judgment")
        if query.status == STATUS_UNJUDGED and j:
            continue
        if query.status not in (STATUS_ALL, STATUS_UNJUDGED) and (j or {}).get("result_code") != query.status:
            continue
        if any(js_str(r.get(name)) not in sel for name, sel in query.narrow.items()):
            continue
        if q and not any(q in js_str(v).lower() for v in r.values() if not isinstance(v, dict | list)):
            continue
        out.append(r)
    return out


def _cell_value(r: dict[str, Any], col: str) -> Any:
    j = r.get("judgment") or {}
    if col == "_judgment":
        return j.get("result_code") or ""
    if col == "_judged_by":
        return j.get("judged_by_name") or ""
    return r.get(col)


def _natural(s: str) -> tuple:
    """R2가 R10보다 앞 (TanStack Table의 alphanumeric 정렬과 같은 결과)"""
    return tuple((0, int(p), "") if p.isdigit() else (1, 0, p.lower()) for p in _DIGITS.split(s) if p)


def sort_rows(rows: list[dict[str, Any]], query: ExportQuery) -> list[dict[str, Any]]:
    """정렬 없으면 받은 순서 그대로. 빈 값은 방향과 관계없이 맨 뒤. 같은 값은 원래 순서 유지(안정 정렬)."""
    col = query.sort
    if not col:
        return rows
    filled = [r for r in rows if _cell_value(r, col) not in (None, "")]
    empty = [r for r in rows if _cell_value(r, col) in (None, "")]
    numeric = all(isinstance(_cell_value(r, col), int | float) for r in filled)
    key = (lambda r: _cell_value(r, col)) if numeric else (lambda r: _natural(js_str(_cell_value(r, col))))
    return sorted(filled, key=key, reverse=query.desc) + empty


# ---------------------------------------------------------------- 셀 값
def safe_text(v: str) -> str:
    """수식 주입 방지: 수식으로 읽힐 수 있는 글자는 앞에 '를 붙여 글자로 저장한다."""
    return "'" + v if v.startswith(_FORMULA_START) else v


def to_kst(v: Any) -> datetime | str | None:
    """API 값(UTC ISO 문자열)을 KST로. 시간대가 없으면 UTC로 본다. 엑셀은 시간대를 모르므로 시간대를 뗀다.
    날짜로 읽을 수 없는 값은 파일 전체를 실패시키지 않고 글자 그대로 둔다."""
    if v in (None, ""):
        return None
    try:
        ts = pd.Timestamp(v)
    except (ValueError, TypeError):
        return safe_text(js_str(v))
    if pd.isna(ts):
        return None
    ts = ts.tz_localize(UTC) if ts.tzinfo is None else ts
    return ts.tz_convert(KST).tz_localize(None).to_pydatetime()


def _number_format(digits: int | None) -> str:
    return "0." + "0" * digits if digits else ("0" if digits == 0 else "General")


# ---------------------------------------------------------------- 파일
def file_name(project_name: str, kind: str, now: datetime) -> str:
    """{프로젝트}_{판정대상|판정이력}_{YYYYMMDD_HHmm}.xlsx (KST)"""
    label = {"items": "판정대상", "history": "판정이력"}[kind]
    safe = re.sub(r'[\\/:*?"<>|\s]+', "_", project_name).strip("_") or "export"
    return f"{safe}_{label}_{now.astimezone(KST):%Y%m%d_%H%M}.xlsx"


def content_disposition(name: str) -> str:
    """한글 이름은 filename*=UTF-8''…로. filename=은 글자를 지원하지 않는 옛 브라우저용 ASCII 대체 이름"""
    ascii_name = name.encode("ascii", "ignore").decode() or "export.xlsx"
    ascii_name = re.sub(r"_+", "_", ascii_name).lstrip("_") or "export.xlsx"
    return f"attachment; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(name)}"


@dataclass
class ExportContext:
    project: Project
    kind: str  # items | history
    user_name: str
    user_emp_no: str
    server_filters: dict[str, str]
    now: datetime


def build_workbook(rows: list[dict[str, Any]], query: ExportQuery, ctx: ExportContext) -> bytes:
    p = ctx.project
    specs: dict[str, ColumnSpec] = {c.name: c for c in p.columns}
    labels = exportable_columns(p)
    rc_label = {rc.code: rc.label for rc in p.result_codes}

    wb = Workbook()
    ws = wb.active
    ws.title = "목록"
    headers = [labels[c] + (" (KST)" if (s := specs.get(c)) and s.kind == "date" else "") for c in query.columns]
    ws.append(headers)
    for cell in ws[1]:
        cell.font = Font(bold=True)

    widths = [len(h) for h in headers]
    for i, r in enumerate(rows, start=2):
        for j, col in enumerate(query.columns, start=1):
            v = _cell_value(r, col)
            spec = specs.get(col)
            cell = ws.cell(row=i, column=j)
            if col == "_judgment":
                v = rc_label.get(v, v)
            if spec and spec.kind == "number" and isinstance(v, int | float) and not isinstance(v, bool):
                cell.value = v
                cell.number_format = _number_format(spec.digits)
                text_len = len(f"{v:.{spec.digits}f}") if spec.digits is not None else len(str(v))
            elif spec and spec.kind == "date":
                cell.value = to_kst(v)
                cell.number_format = "yyyy-mm-dd hh:mm"
                text_len = 16
            elif v is None or v == "":
                text_len = 0
            else:
                cell.value = safe_text(js_str(v))
                text_len = len(cell.value)
            widths[j - 1] = max(widths[j - 1], text_len)

    ws.freeze_panes = "A2"
    if query.columns:
        ws.auto_filter.ref = f"A1:{get_column_letter(len(query.columns))}{max(len(rows) + 1, 1)}"
    for j, w in enumerate(widths, start=1):
        # 한글은 영문보다 넓어 1.2배 여유를 둔다. 너무 넓은 컬럼(코멘트 등)은 60에서 자른다.
        ws.column_dimensions[get_column_letter(j)].width = min(60, max(8, round(w * 1.2) + 2))

    filter_label = {f.name: f.label for f in p.filters}
    status_label = {STATUS_ALL: "전체", STATUS_UNJUDGED: "미판정", **rc_label}
    lines: list[tuple[str, str]] = [("프로젝트", f"{p.name} ({p.code})"),
                                    ("화면", {"items": "판정 대상", "history": "판정 이력"}[ctx.kind])]
    if "from" in ctx.server_filters or "to" in ctx.server_filters:
        lines.append(("기간", f"{ctx.server_filters.get('from', '')} ~ {ctx.server_filters.get('to', '')}"))
    lines += [(filter_label.get(k, k), v) for k, v in ctx.server_filters.items() if k not in ("from", "to")]
    lines.append(("판정 상태", status_label.get(query.status, query.status)))
    lines += [(filter_label.get(k, k), ", ".join(v)) for k, v in query.narrow.items()]
    if query.q:
        lines.append(("검색어", query.q))
    if query.sort:
        lines.append(("정렬", f"{labels[query.sort]} {'내림차순' if query.desc else '오름차순'}"))
    _conditions_sheet(wb, lines, len(rows), ctx)

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


HISTORY_ACTION_LABEL = {"create": "신규", "update": "수정", "revoke": "취소"}


def build_history_workbook(rows: list[dict[str, Any]], ctx: ExportContext, stage_labels: dict[str, str]) -> bytes:
    """판정 이력 엑셀. 컬럼은 이력 화면과 같다: 판정일시(KST), [단계], 대상 키 컬럼, 구분, 결과, 판정자, 코멘트, 버전.
    rows는 JudgmentLogRow.model_dump() 값. stage_labels가 둘 이상이면(판정 단계가 있는 프로젝트) '단계' 컬럼을 넣는다."""
    p = ctx.project
    col_label = {c.name: c.label for c in p.columns}
    rc_label = {rc.code: rc.label for rc in p.result_codes}
    with_stage = len(stage_labels) > 1
    headers = ["판정일시 (KST)", *(["단계"] if with_stage else []),
               *(col_label.get(f, f) for f in p.target_key_fields), "구분", "결과", "판정자", "코멘트", "버전"]

    wb = Workbook()
    ws = wb.active
    ws.title = "목록"
    ws.append(headers)
    for cell in ws[1]:
        cell.font = Font(bold=True)
    widths = [len(h) for h in headers]
    for r in rows:
        attrs = r.get("attrs") or {}
        values: list[Any] = [
            to_kst(r["judged_at"]),
            *([stage_labels.get(r["stage"], r["stage"])] if with_stage else []),
            *(attrs.get(f) for f in p.target_key_fields),
            HISTORY_ACTION_LABEL.get(r["action"], r["action"]),
            None if r["action"] == "revoke" else rc_label.get(r["result_code"], r["result_code"]),
            r["judged_by_name"], r.get("comment"), r["version"],
        ]
        ws.append([v if isinstance(v, int | float | datetime) or v in (None, "") else safe_text(js_str(v))
                   for v in values])
        ws.cell(row=ws.max_row, column=1).number_format = "yyyy-mm-dd hh:mm"
        for j, v in enumerate(values):
            widths[j] = max(widths[j], 16 if j == 0 else len(js_str(v)) if v not in (None, "") else 0)
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = f"A1:{get_column_letter(len(headers))}{len(rows) + 1}"
    for j, w in enumerate(widths, start=1):
        ws.column_dimensions[get_column_letter(j)].width = min(60, max(8, round(w * 1.2) + 2))

    f = ctx.server_filters
    lines: list[tuple[str, str]] = [("프로젝트", f"{p.name} ({p.code})"), ("화면", "판정 이력")]
    if "from" in f or "to" in f:
        lines.append(("판정일 (KST)", f"{f.get('from', '')} ~ {f.get('to', '')} (끝 날짜 제외)"))
    if f.get("stage"):
        lines.append(("단계", stage_labels.get(f["stage"], f["stage"])))
    if f.get("result_code"):
        lines.append(("결과", rc_label.get(f["result_code"], f["result_code"])))
    if f.get("judged_by"):
        lines.append(("판정자", f["judged_by"]))
    if f.get("q"):
        lines.append(("대상", f["q"]))
    _conditions_sheet(wb, lines, len(rows), ctx)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _conditions_sheet(wb: Workbook, lines: list[tuple[str, str]], n: int, ctx: ExportContext) -> None:
    cond = wb.create_sheet("조건")
    lines = [*lines, ("행 수", str(n)), ("내려받은 사람", f"{ctx.user_name} ({ctx.user_emp_no})"),
             ("내려받은 시각 (KST)", f"{ctx.now.astimezone(KST):%Y-%m-%d %H:%M}")]
    for k, v in lines:
        cond.append([k, safe_text(v)])
        cond.cell(row=cond.max_row, column=1).font = Font(bold=True)
    cond.column_dimensions["A"].width = 22
    cond.column_dimensions["B"].width = 60


def check_limit(n: int) -> None:
    if n > MAX_ROWS:
        raise AppError(ErrorCode.VALIDATION_ERROR,
                       f"한 번에 {MAX_ROWS:,}행까지 내려받을 수 있습니다 (지금 {n:,}행). 조건을 좁혀 주세요.")
