// env=local 전용 가짜 로그인. dev/prod에서는 /auth/login이 회사 SSO로 보낸다.
import { useState } from "react";
import { api } from "@/lib/api";

export default function LocalLogin() {
  const [empNo, setEmpNo] = useState("100001");
  const raw = new URLSearchParams(location.search).get("next") ?? "/";
  // 앱 내부 경로만 허용 (//host, /\host 같은 외부 주소 차단)
  const next = raw.startsWith("/") && !raw.startsWith("//") && !raw.includes("\\") ? raw : "/";
  const login = async () => {
    await api("/auth/local-login", { json: { emp_no: empNo } });
    location.assign(next);
  };
  return (
    <div className="flex h-screen items-center justify-center">
      <div className="surface flex w-96 flex-col gap-4 p-8">
        <p className="overline">판정 포털</p>
        <h1 className="page-title text-2xl">로컬 개발 로그인</h1>
        <p className="text-xs text-muted-foreground">관리자로 들어가려면 .env의 ADMIN_EMP_NOS에 사번을 넣으세요.</p>
        <input aria-label="사번" className="field tnum" value={empNo} onChange={(e) => setEmpNo(e.target.value)} />
        <button className="btn btn-primary" onClick={() => void login()}>로그인</button>
      </div>
    </div>
  );
}
