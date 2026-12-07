import { Link } from "react-router-dom";
import PageContainer from "@/components/layout/PageContainer";

export default function NotFound() {
  return (
    <PageContainer>
      <p className="overline mb-2">404</p>
      <p className="page-title">페이지를 찾을 수 없습니다.</p>
      <Link to="/" className="mt-6 inline-block text-primary underline decoration-border underline-offset-4 hover:decoration-primary">홈으로</Link>
    </PageContainer>
  );
}
