// 화면 표시용 이름 (코드 → 한글). 백엔드 코드 값은 바꾸지 않는다.
import type { VocCategory, VocStatus } from "@/lib/types";

export const VOC_CATEGORY: Record<VocCategory, string> = { bug: "오류", improve: "개선 요청", question: "문의", etc: "기타" };
export const VOC_STATUS: Record<VocStatus, string> = { open: "접수", in_progress: "처리 중", done: "완료", rejected: "반려" };
