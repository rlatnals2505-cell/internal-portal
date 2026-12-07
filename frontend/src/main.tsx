import React, { lazy, Suspense } from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, HashRouter } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";
import { installClientErrorReporter } from "@/lib/api";
import App from "@/App";
import "@/styles.css";

installClientErrorReporter();

// UI 미리보기(mode=mock): 정적 파일만으로 열리도록 해시 라우터 + 미리보기 안내 막대.
// 일반 빌드에서는 __MOCK__=false라 아래 import가 번들에서 빠진다.
const Router = __MOCK__ ? HashRouter : BrowserRouter;
const MockBanner = __MOCK__ ? lazy(() => import("@/mocks/MockBanner")) : null;

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <Router>
        {MockBanner && <Suspense fallback={null}><MockBanner /></Suspense>}
        <App />
      </Router>
    </QueryClientProvider>
  </React.StrictMode>,
);
