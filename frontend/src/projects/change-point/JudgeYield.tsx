// 변경점 관리 '수율 판정' 탭: 공통 판정 화면을 수율 단계(stage="yield")로 쓴다.
// 수율 예정일이 지난 변경점만 보이고, 판정 키는 PUB_NO=..|STAGE=YIELD라 Inline 판정과 섞이지 않는다.
// 컬럼·필터·자동판정은 백엔드 config.py의 stages와 service(수율 요약 배치)에서 정한다.
import JudgePage from "@/pages/JudgePage";

export default function JudgeYield() {
  return <JudgePage code="change_point" stage="yield" />;
}
