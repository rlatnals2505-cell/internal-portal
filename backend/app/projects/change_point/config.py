"""변경점 관리 프로젝트 선언.

사전공정에서 변경점(장비·RCP·Chamber 변경 등)이 생기면, 영향공정 계측값이 변경 전후로 달라지지 않았는지 확인하고 판정한다.
- 리스트: 변경점 1건 = 1행 (고유값 pub_no). 변경점 시스템이 자동으로 쌓는 목록을 조회한다.
- 팝업: 계측 항목마다 x=시간, y=계측값 스캐터. 범례는 Wafer가 사전공정에서 거친 장비·RCP·Chamber.
"""

from dataclasses import replace
from typing import Any

from app.core.project import Filter, Job, Project, Stage
from app.core.schemas import ColumnSpec, ResultCodeSpec
from app.projects.change_point.autojudge import Rules

# 자동판정 기준값 (docs/decisions/change-point-auto-judgment.md). 초기값이며 현업 확인 후 조정한다.
AUTO_JUDGE_RULES = Rules()
# 파라미터별 덮어쓰기: 키는 "파라미터" 또는 "계측 스텝|파라미터". 예: {"PARTICLE": {"mean_effect": 1.0}}
AUTO_JUDGE_OVERRIDES: dict[str, dict[str, Any]] = {}
# Defect 자동판정: 개수가 늘어날 때만 문제로 보고, 관리 상한은 Poisson 분포로 잡는다(드문 유형의 오탐 방지).
# 덮어쓰기 키는 "Defect 합계", "Defect PARTICLE"처럼 줄 이름을 쓴다
DEFECT_RULES = replace(AUTO_JUDGE_RULES, direction="up", count_data=True)
DEFECT_TOP = 5  # 팝업·자동판정에 따로 보일 Defect 유형 수 (개수 많은 순). 나머지는 '기타'로 묶는다
# 수율 자동판정 (docs/decisions/change-point-yield-stage.md). 수율 %는 떨어질 때만, 불량 Bin 비율은 늘어날 때만 문제
YIELD_RULES = replace(AUTO_JUDGE_RULES, direction="down", min_delta=0.5)  # 수율 0.5%p 미만 변화는 Pass
BIN_RULES = replace(AUTO_JUDGE_RULES, direction="up", min_delta=0.2)  # Bin 비율 0.2%p 미만 변화는 Pass
YIELD_BIN_TOP = 5  # 팝업·자동판정에 보일 불량 Bin 수 (전체 불량이 많은 순)
YIELD_LOOKBACK_DAYS = 120  # 수율 배치가 요약을 만드는 변경점 범위 (변경 날짜 기준)
# 수율 준비 조건: 예정일이 지났고, 변경 후 Wafer 중 수율이 나온 비율이 이 값 이상이거나 예정일 + 이 일수가 지났을 때
YIELD_MIN_COLLECTION = 0.8
YIELD_GRACE_DAYS = 7
# 3단계 스위치: True면 팝업을 '자동판정 Fail만 보기'로 연다 (개인 설정이 있으면 그것이 우선). 정합성 확인 후 켠다
AUTO_JUDGE_FOCUS = False

project = Project(
    code="change_point",
    name="변경점 관리",
    category="공정",
    refresh_mode="realtime",  # 변경점은 수시로 생기므로 짧은 캐시로 조회
    cache_ttl_sec=300,
    target_key_fields=["pub_no"],
    columns=[
        ColumnSpec(name="pub_no", label="PUB No"),
        ColumnSpec(name="change_date", label="변경 날짜", kind="date"),
        ColumnSpec(name="pre_process", label="사전공정"),
        ColumnSpec(name="affected_process", label="영향공정"),
        ColumnSpec(name="comment", label="코멘트"),
        # 자동판정 (service가 계산). 판정을 돕는 값이라 최종판정 옆에 둔다
        ColumnSpec(name="auto_result", label="자동판정", kind="status"),
        ColumnSpec(name="auto_fail_params", label="Fail 파라미터"),
        # 수율 단계와 최종 상태 (service.finalize_rows가 단계별 판정으로 채운다)
        ColumnSpec(name="yield_status", label="수율", kind="status"),
        ColumnSpec(name="final_status", label="최종", kind="status"),
    ],
    filters=[
        Filter("period", "변경 기간", "date_range", server=True, default_days=30),
        Filter("affected_process", "영향공정", "multi_select"),
        Filter("auto_result", "자동판정", "multi_select"),
        Filter("final_status", "최종", "multi_select"),
    ],
    # phase(변경 전/후)는 service가 변경 시점으로 나눠 만드는 컬럼
    color_by=["phase", "pre_eqp", "pre_rcp", "pre_chamber"],
    color_by_labels={"pre_eqp": "사전공정 장비", "pre_rcp": "사전공정 RCP", "pre_chamber": "사전공정 Chamber",
                     "phase": "변경 전/후"},
    default_color_by="phase",
    result_codes=[
        ResultCodeSpec(code="OK", label="이상 없음", color="#3f6b4a", color_dark="#8dbb98"),
        ResultCodeSpec(code="NG", label="이상 있음", color="#9b2f2f", color_dark="#e08a82"),
        ResultCodeSpec(code="HOLD", label="재확인", color="#8a5f1a", color_dark="#d9ac5f"),
    ],
    auto_judge_focus=AUTO_JUDGE_FOCUS,
    # 판정 단계: 기본 = Inline(Response·Defect), 추가 = 수율. 최종 상태는 두 판정을 자동으로 합친다 (service.finalize_rows)
    default_stage_label="Inline 판정",
    stages=[
        Stage(
            code="yield", label="수율 판정", key_extra={"stage": "YIELD"},  # 판정 키 PUB_NO=..|STAGE=YIELD
            columns=[
                ColumnSpec(name="pub_no", label="PUB No"),
                ColumnSpec(name="change_date", label="변경 날짜", kind="date"),
                ColumnSpec(name="pre_process", label="사전공정"),
                ColumnSpec(name="affected_process", label="영향공정"),
                ColumnSpec(name="yield_due", label="수율 예정일", kind="date"),
                ColumnSpec(name="first_status", label="Inline 판정", kind="status"),
                ColumnSpec(name="auto_result", label="수율 자동판정", kind="status"),
                ColumnSpec(name="auto_fail_params", label="Fail 항목"),
                ColumnSpec(name="final_status", label="최종", kind="status"),
            ],
            filters=[
                Filter("period", "변경 기간", "date_range", server=True, default_days=YIELD_LOOKBACK_DAYS),
                Filter("affected_process", "영향공정", "multi_select"),
                Filter("auto_result", "수율 자동판정", "multi_select"),
                Filter("final_status", "최종", "multi_select"),
            ],
            color_by_labels={"pre_eqp": "사전공정 장비", "pre_rcp": "사전공정 RCP", "pre_chamber": "사전공정 Chamber",
                             "phase": "변경 전/후 (통과 시각)"},
        ),
    ],
    # 수율 요약 배치: 예정일이 지난 변경점의 Wafer × Bin 요약을 미리 만들어 캐시에 둔다 (수율 원본이 매우 커서)
    jobs=[Job(name="yield_summary", cron="0 5 * * *", func="service:build_yield_summary")],
)
