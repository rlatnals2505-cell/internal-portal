/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

// mode=mock: UI 미리보기. 백엔드 없이 src/mocks/의 가짜 API로 동작한다 (docs/ui-preview.md).
//  - __MOCK__ 상수로 분기하므로 일반 빌드에서는 mock 코드가 번들에서 통째로 빠진다.
//  - 정적 파일 공유용: 상대 경로(base "./") + 해시 라우터 → 어느 웹 경로에 올려도 열린다.
export default defineConfig(({ mode }) => {
  const mock = mode === "mock";
  return {
    base: mock ? "./" : "/",
    define: { __MOCK__: JSON.stringify(mock) },
    plugins: [react(), tailwindcss()],
    resolve: { alias: { "@": path.resolve(__dirname, "src") } },
    server: {
      port: 5173,
      proxy: mock ? undefined : { "/api": "http://localhost:8000", "/auth": "http://localhost:8000" },
    },
    // Plotly(약 1.4MB)는 판정 화면에서만 lazy 로드되므로 경고 한도를 높인다
    build: { outDir: mock ? "dist-mock" : "dist", sourcemap: !mock, chunkSizeWarningLimit: 1600 },
    test: { environment: "node" },
  };
});
