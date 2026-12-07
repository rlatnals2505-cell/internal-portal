import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", "dist-mock", "src/api/generated"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx}"],
    languageOptions: { globals: globals.browser },
    plugins: { "react-hooks": reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // 폐쇄망: 전체 plotly 번들·외부 URL 금지
      "@typescript-eslint/no-restricted-imports": ["error", { paths: [
        { name: "plotly.js", message: "plotly.js-cartesian-dist-min만 사용하세요 (타입 import만 허용).", allowTypeImports: true },
        { name: "plotly.js-dist", message: "plotly.js-cartesian-dist-min만 사용하세요." },
      ] }],
      "no-restricted-syntax": ["error",
        { selector: "Literal[value=/^https?:\\/\\//]", message: "외부 URL을 코드에 넣지 마세요 (폐쇄망)." },
        { selector: "Literal[value=/(^|\\s)(bg|text|border)-(white|black)(\\s|$)/]", message: "고정 색 대신 테마 변수(bg-background 등)를 쓰세요." },
      ],
    },
  },
  // 프로젝트끼리 import 금지: 각 프로젝트 폴더는 다른 프로젝트 폴더를 참조할 수 없다
  {
    files: ["src/projects/*/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [
        { group: ["@/projects/*/*", "../*/*", "!../_shared/*"], message: "다른 프로젝트를 import 하지 마세요. 공통이 필요하면 core에 요청하세요." },
      ] }],
    },
  },
);
