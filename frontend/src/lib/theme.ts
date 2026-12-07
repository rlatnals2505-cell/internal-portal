// 테마(라이트·다크·시스템)와 표 밀도(보통·촘촘). docs/decisions/design-system-v2.md 4.6절, 6.1절.
// - 첫 화면 깜빡임을 막으려고 localStorage에도 두고(index.html이 렌더링 전에 읽는다), 서버 설정(/api/preferences)에도 저장한다.
// - 다크 여부는 이 파일의 useIsDark() 하나로만 판단한다.
import { create } from "zustand";
import { savePreference } from "@/lib/queries";

export type ThemeMode = "light" | "dark" | "system";
export type Density = "comfortable" | "compact";

const systemDark = () => typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;

export function isDark(mode: ThemeMode) {
  return mode === "dark" || (mode === "system" && systemDark());
}

function stored<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const v = localStorage.getItem(key) as T | null;
    return v && allowed.includes(v) ? v : fallback;
  } catch {
    return fallback;
  }
}

function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* 저장 불가 환경 */
  }
}

interface ThemeState {
  mode: ThemeMode;
  /** 실제로 다크로 그리고 있는지 (시스템 모드면 OS 설정을 따른다) */
  dark: boolean;
  density: Density;
  /** 테마가 바뀔 때마다 증가. 차트가 이 값을 보고 색만 다시 입힌다. */
  revision: number;
  setMode: (mode: ThemeMode, persist?: boolean) => void;
  setDensity: (density: Density, persist?: boolean) => void;
}

export const useTheme = create<ThemeState>((set) => {
  const mode = stored<ThemeMode>("theme", ["light", "dark", "system"], "light");
  return {
    mode,
    dark: isDark(mode),
    density: stored<Density>("density", ["comfortable", "compact"], "comfortable"),
    revision: 0,
    setMode: (next, persist = true) => {
      const dark = isDark(next);
      document.documentElement.classList.toggle("dark", dark);
      remember("theme", next);
      if (persist) void savePreference("global", "theme", next).catch(() => undefined);
      set((s) => ({ mode: next, dark, revision: s.revision + 1 }));
    },
    setDensity: (density, persist = true) => {
      document.documentElement.setAttribute("data-density", density);
      remember("density", density);
      if (persist) void savePreference("global", "density", density).catch(() => undefined);
      set({ density });
    },
  };
});

/** 판정 색(result_codes의 color / color_dark)을 고를 때 쓴다 */
export const useIsDark = () => useTheme((s) => s.dark);

// 시스템 모드에서 OS 테마가 바뀌면 따라간다
if (typeof matchMedia === "function") {
  matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => {
    const { mode, setMode } = useTheme.getState();
    if (mode === "system") setMode("system", false);
  });
}
