// 템플릿: make new-project kind=dashboard 로 복사된다. 대부분의 대시보드 메뉴는 공통 DashboardPage를 그대로 쓰면 된다.
import DashboardPage from "@/pages/DashboardPage";

export default function Dashboard() {
  return <DashboardPage code="__project__" />;
}
