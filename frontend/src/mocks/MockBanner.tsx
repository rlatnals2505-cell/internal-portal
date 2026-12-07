// UI 미리보기 안내 막대 (mode=mock에서만 보인다).
// 역할을 바꿔 보며 화면을 확인하고, [초기화]로 가짜 데이터를 처음 상태로 되돌린다.
import { useState, useSyncExternalStore } from "react";
import { Eye, RotateCcw, X } from "lucide-react";
import { queryClient } from "@/lib/queryClient";
import { getPersona, resetMock, setPersona, subscribe, type Persona } from "@/mocks/server";

const PERSONAS: { value: Persona; label: string }[] = [
  { value: "admin", label: "포털 관리자 (admin)" },
  { value: "manager", label: "담당자 (manager)" },
  { value: "judge", label: "판정자 (judge)" },
  { value: "viewer", label: "조회자 (viewer)" },
  { value: "none", label: "권한 없음" },
];

export default function MockBanner() {
  const persona = useSyncExternalStore(subscribe, getPersona);
  const [open, setOpen] = useState(true);
  const refresh = () => void queryClient.invalidateQueries();

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} aria-label="미리보기 설정 열기"
        className="fixed bottom-3 left-3 z-40 rounded-full border border-border bg-surface p-2 text-primary shadow">
        <Eye size={16} />
      </button>
    );
  }
  return (
    <div role="region" aria-label="UI 미리보기 설정"
      className="surface fixed bottom-4 left-4 z-40 flex items-center gap-3 px-4 py-2 text-xs shadow-lg">
      <span className="flex items-center gap-1 font-medium text-primary"><Eye size={14} /> UI 미리보기 · 가짜 데이터</span>
      <label className="flex items-center gap-1">
        <span className="text-muted-foreground">내 역할</span>
        <select className="field h-7 px-2 text-xs" value={persona}
          onChange={(e) => { setPersona(e.target.value as Persona); refresh(); }}>
          {PERSONAS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
        </select>
      </label>
      <button className="btn btn-sm"
        title="판정·권한 요청 등 이 브라우저에서 바꾼 내용을 모두 지웁니다"
        onClick={() => { if (window.confirm("미리보기 데이터를 처음 상태로 되돌릴까요?")) { resetMock(); refresh(); } }}>
        <RotateCcw size={12} /> 초기화
      </button>
      <button className="text-muted-foreground hover:text-foreground" onClick={() => setOpen(false)} aria-label="접기">
        <X size={14} />
      </button>
    </div>
  );
}
