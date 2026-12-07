// FastAPI OpenAPI 스펙에서 타입과 호출 함수를 생성한다. 백엔드 실행 중에 `npm run api:gen`.
// 생성 결과(src/api/generated)는 직접 수정하지 않는다.
export default {
  portal: {
    input: "http://localhost:8000/api/openapi.json",
    output: { target: "src/api/generated/portal.ts", client: "react-query", mode: "single" },
  },
};
