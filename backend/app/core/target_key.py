"""판정 대상 키. 같은 대상이 다른 키로 저장되지 않도록 반드시 이 함수로만 만든다.

규칙: 키는 대문자·알파벳순, 값은 앞뒤 공백 제거 후 대문자. 'KEY=VALUE|KEY=VALUE'
예: {"wafer": 5, "lot": "a123"} -> "LOT=A123|WAFER=5"
"""

from collections.abc import Mapping
from typing import Any

_FORBIDDEN = ("|", "=")


def _norm_value(value: Any) -> str:
    if value is None:
        raise ValueError("target_key 값에 None을 쓸 수 없습니다.")
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    text = str(value).strip().upper()
    if not text:
        raise ValueError("target_key 값이 비어 있습니다.")
    if any(ch in text for ch in _FORBIDDEN):
        raise ValueError(f"target_key 값에 '|' 또는 '='를 쓸 수 없습니다: {text}")
    return text


def make_target_key(attrs: Mapping[str, Any], fields: list[str] | None = None) -> str:
    """attrs에서 fields(프로젝트 config의 target_key_fields)만 골라 키를 만든다."""
    keys = fields if fields is not None else list(attrs.keys())
    missing = [k for k in keys if k not in attrs]
    if missing:
        raise ValueError(f"target_key 필드가 없습니다: {missing}")
    parts = sorted((k.strip().upper(), _norm_value(attrs[k])) for k in keys)
    return "|".join(f"{k}={v}" for k, v in parts)


def parse_target_key(key: str) -> dict[str, str]:
    result: dict[str, str] = {}
    for part in key.split("|"):
        k, _, v = part.partition("=")
        if not k or not v:
            raise ValueError(f"잘못된 target_key: {key}")
        result[k.lower()] = v
    return result
