// 템플릿: make new-project 로 복사된다. 대부분의 프로젝트는 공통 JudgePage를 그대로 쓰면 된다.
import JudgePage from "@/pages/JudgePage";

export default function Judge() {
  return <JudgePage code="__project__" />;
}
