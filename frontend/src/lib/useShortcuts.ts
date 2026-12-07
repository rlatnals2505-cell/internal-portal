import { useEffect } from "react";

/** 판정 팝업 단축키. 입력창에 포커스가 있으면 숫자키는 무시한다. */
export function useShortcuts(map: Record<string, (e: KeyboardEvent) => void>, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable]");
      const combo = `${e.ctrlKey || e.metaKey ? "Ctrl+" : ""}${e.key}`;
      const fn = map[combo];
      if (!fn) return;
      if (typing && !combo.startsWith("Ctrl+") && combo !== "Escape") return;
      e.preventDefault();
      fn(e);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [map, enabled]);
}
