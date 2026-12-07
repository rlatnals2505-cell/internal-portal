// 판정 팝업 단위 상태: 범례 기준과 숨긴 범례 항목을 30개 그래프가 공유한다.
// 팝업을 닫으면 reset()으로 비운다 (범례 기준은 매번 프로젝트 기본값으로 시작).
// "모양 구분"(스캐터 마커 모양을 범례 값마다 다르게, design-system-v2.md 4.4절)은 개인 설정이라 reset해도 유지한다.
import { create } from "zustand";
import { savePreference } from "@/lib/queries";

interface PopupChartState {
  colorBy: string | null;
  hidden: Set<string>;
  shapes: boolean;
  setColorBy: (v: string | null) => void;
  setShapes: (on: boolean) => void;
  toggle: (name: string) => void;
  isolate: (name: string, all: string[]) => void;
  reset: (colorBy: string | null) => void;
}

const initialShapes = (() => {
  try {
    return localStorage.getItem("marker_shapes") !== "off";
  } catch {
    return true;
  }
})();

export const usePopupCharts = create<PopupChartState>((set) => ({
  colorBy: null,
  hidden: new Set(),
  shapes: initialShapes,
  setColorBy: (colorBy) => set({ colorBy, hidden: new Set() }),
  setShapes: (shapes) => {
    try {
      localStorage.setItem("marker_shapes", shapes ? "on" : "off");
    } catch {
      /* 저장 불가 환경 */
    }
    void savePreference("global", "marker_shapes", shapes).catch(() => undefined);
    set({ shapes });
  },
  toggle: (name) =>
    set((s) => {
      const hidden = new Set(s.hidden);
      if (hidden.has(name)) hidden.delete(name);
      else hidden.add(name);
      return { hidden };
    }),
  isolate: (name, all) =>
    set((s) => {
      const onlyThis = all.every((n) => n === name || s.hidden.has(n)) && !s.hidden.has(name);
      return { hidden: onlyThis ? new Set() : new Set(all.filter((n) => n !== name)) };
    }),
  reset: (colorBy) => set({ colorBy, hidden: new Set() }),
}));
