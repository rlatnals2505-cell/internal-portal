// 일반 빌드(dist)에 UI 미리보기용 mock 코드·가짜 데이터가 섞이지 않았는지 확인한다.
// src/mocks/server.ts의 MOCK_MARKER 문자열이 dist 안에 있으면 빌드를 실패시킨다.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const MARKER = "__PORTAL_UI_PREVIEW_MOCK__";
const walk = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const hits = walk("dist").filter((f) => /\.(js|html|json)$/.test(f) && readFileSync(f, "utf8").includes(MARKER));
if (hits.length) {
  console.error(`mock 코드가 일반 빌드에 포함되었습니다: ${hits.join(", ")}`);
  process.exit(1);
}
console.log("check-no-mock: OK");
