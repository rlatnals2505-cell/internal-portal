// 모든 API 호출은 이 파일을 거친다. 컴포넌트에서 fetch를 직접 쓰지 않는다.

export type ErrorCode =
  | "UNAUTHENTICATED" | "FORBIDDEN" | "NOT_FOUND" | "JUDGMENT_CONFLICT" | "VALIDATION_ERROR"
  | "TOO_MANY_REQUESTS" | "UPSTREAM_ERROR" | "UPSTREAM_AUTH_FAILED" | "UPSTREAM_TIMEOUT" | "INTERNAL_ERROR";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: ErrorCode,
    message: string,
    public requestId: string | null,
    public detail: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/** UI 미리보기(mode=mock)에서는 서버 대신 src/mocks/의 가짜 API가 응답한다. 일반 빌드에서는 이 분기가 통째로 빠진다. */
async function send(path: string, init: RequestInit): Promise<Response> {
  if (__MOCK__) {
    const { mockFetch } = await import("@/mocks/server");
    return mockFetch(path, init);
  }
  return fetch(path, init);
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  const method = (rest.method ?? (json !== undefined ? "POST" : "GET")).toUpperCase();
  const res = await send(path, {
    ...rest,
    method,
    credentials: "same-origin",
    headers: {
      Accept: "application/json",
      ...(json !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(method !== "GET" ? { "x-portal-request": "1" } : {}), // 백엔드 CSRF 확인용
      ...headers,
    },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  if (res.ok) return (await res.json()) as T;
  throw await toApiError(res);
}

async function toApiError(res: Response): Promise<ApiError> {
  let body: { code?: ErrorCode; message?: string; request_id?: string; detail?: Record<string, unknown> } = {};
  try {
    body = await res.json();
  } catch {
    /* 본문 없음 */
  }
  const err = new ApiError(res.status, body.code ?? "INTERNAL_ERROR", body.message ?? "오류가 발생했습니다.",
    body.request_id ?? null, body.detail ?? {});
  if (err.code === "UNAUTHENTICATED") {
    const next = encodeURIComponent(location.pathname + location.search);
    location.assign(`/auth/login?next=${next}`);
  }
  return err;
}

/** Content-Disposition에서 파일 이름. 한글 이름은 filename*=UTF-8''… 쪽에 있다. */
export function dispositionFileName(header: string | null, fallback: string): string {
  const star = header?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  if (star) {
    try {
      return decodeURIComponent(star.trim());
    } catch {
      /* 잘못된 인코딩이면 아래로 */
    }
  }
  return header?.match(/filename="?([^";]+)"?/i)?.[1] ?? fallback;
}

/** 파일 응답(엑셀 등)을 받아 브라우저 다운로드로 저장한다. 실패하면 api()와 같은 ApiError를 던진다. */
export async function apiDownload(path: string, fallbackName = "download"): Promise<string> {
  const res = await send(path, { method: "GET", credentials: "same-origin", headers: { Accept: "*/*" } });
  if (!res.ok) throw await toApiError(res);
  const name = dispositionFileName(res.headers.get("Content-Disposition"), fallbackName);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000); // 일부 브라우저는 클릭 직후 해제하면 저장이 끊긴다
  return name;
}

/** 화면 오류를 서버 로그로 보낸다 (/api/client-errors). */
export function installClientErrorReporter() {
  if (__MOCK__) return; // 미리보기에는 보낼 서버가 없다
  const send = (message: string, stack?: string) => {
    const project = location.pathname.match(/^\/p\/([^/]+)/)?.[1] ?? null;
    void fetch("/api/client-errors", {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json", "x-portal-request": "1" },
      body: JSON.stringify({ message: message.slice(0, 2000), stack: stack?.slice(0, 8000), url: location.href, project }),
    }).catch(() => undefined);
  };
  window.addEventListener("error", (e) => send(String(e.message), e.error?.stack));
  window.addEventListener("unhandledrejection", (e) => {
    if (e.reason instanceof ApiError) return; // API 오류는 서버에 이미 기록됨
    send(String(e.reason?.message ?? e.reason), e.reason?.stack);
  });
}
