import { Navigate, Route, Routes, useParams } from "react-router-dom";
import { lazy, Suspense } from "react";
import AppLayout from "@/components/layout/AppLayout";
import Home from "@/pages/Home";
import JudgmentHistory from "@/pages/JudgmentHistory";
import LocalLogin from "@/pages/LocalLogin";
import NotFound from "@/pages/NotFound";
import ProjectSettings from "@/pages/ProjectSettings";
import ProjectVoc, { AllVoc } from "@/pages/Voc";
import { findProject } from "@/projects/registry";
import { PageSkeleton } from "@/components/ui/Skeleton";
import PageContainer from "@/components/layout/PageContainer";

const AdminPage = lazy(() => import("@/pages/admin/AdminPage"));
// 디자인 시스템 v2 시안 (docs/decisions/design-system-v2.md 5절). UI 미리보기(mode=mock)에서만 연결된다.
const DesignPreview = __MOCK__ ? lazy(() => import("@/mocks/design/DesignPreview")) : null;

function ProjectTab() {
  const { project = "", tab = "" } = useParams();
  const def = findProject(project);
  const t = def?.tabs.find((x) => x.path === tab);
  if (!def) return <NotFound />;
  if (!tab) return <Navigate to={`/p/${project}/${def.tabs[0].path}`} replace />;
  if (!t) return <NotFound />;
  const Page = t.page;
  return (
    <Suspense fallback={<PageContainer><PageSkeleton /></PageContainer>}>
      <Page />
    </Suspense>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LocalLogin />} />
      {DesignPreview && (
        <Route path="/__design" element={<Suspense fallback={null}><DesignPreview /></Suspense>} />
      )}
      <Route element={<AppLayout />}>
        <Route index element={<Home />} />
        <Route path="/admin/:tab?" element={
          <Suspense fallback={<PageContainer><PageSkeleton /></PageContainer>}><AdminPage /></Suspense>
        } />
        <Route path="/voc" element={<AllVoc />} />
        <Route path="/p/:project/history" element={<JudgmentHistory />} />
        <Route path="/p/:project/settings" element={<ProjectSettings />} />
        <Route path="/p/:project/voc" element={<ProjectVoc />} />
        <Route path="/p/:project/:tab?/*" element={<ProjectTab />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
