"""사내 emp 테이블: 사번 → 이름·부서·재직 여부.

TODO(확인 필요): emp 테이블 위치. StarRocks로 조회한다면 app/connectors/sql/emp_lookup.sql을 쓰도록 구현한다.
"""

from dataclasses import dataclass

from app.connectors.base import BaseConnector


@dataclass
class Employee:
    emp_no: str
    name: str
    dept: str | None
    is_active: bool


class EmpConnector(BaseConnector):
    name = "emp"

    async def lookup(self, emp_nos: list[str]) -> dict[str, Employee]:
        raise NotImplementedError("TODO: 사내 emp 테이블 조회 구현")


class FakeEmpConnector(BaseConnector):
    name = "emp"

    async def lookup(self, emp_nos: list[str]) -> dict[str, Employee]:
        return {e: Employee(emp_no=e, name=f"사용자{e[-3:]}", dept="개발팀", is_active=True) for e in emp_nos}
