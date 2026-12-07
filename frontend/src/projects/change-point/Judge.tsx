// 변경점 관리 'Inline 판정'(Response·Defect) 탭: 공통 판정 화면(필터 → 요약 → 리스트 → 팝업)을 그대로 쓴다.
// 리스트 컬럼·필터·범례·판정 코드는 백엔드 config.py에서 정한다.
import JudgePage from "@/pages/JudgePage";

export default function Judge() {
  return <JudgePage code="change_point" />;
}
