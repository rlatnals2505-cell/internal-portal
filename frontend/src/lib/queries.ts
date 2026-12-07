import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { api } from "@/lib/api";
import type {
  AccessRequestRow, AdminBatchRun, Dashboard, AdminProject, AdminUsage, AdminUser, AuditLogRow, BatchJobStatus, ConnectorHealth,
  HistoryEvent, Notice, NoticeIn, Voc, VocIn, VocUpdateIn, ItemDetail, ItemsResponse, JudgmentLogRow, JudgmentState, Me, Member,
  ProjectMeta, ProjectSummary, Role, SaveJudgmentIn,
} from "@/lib/types";

export const qk = {
  me: ["me"] as const,
  projects: ["projects"] as const,
  meta: (code: string) => ["meta", code] as const,
  items: (code: string, server: Record<string, string>) => ["items", code, server] as const,
  dashboard: (code: string, server: Record<string, string>) => ["dashboard", code, server] as const,
  detail: (code: string, key: string) => ["detail", code, key] as const,
  history: (code: string, key: string) => ["history", code, key] as const,
  judgmentLog: (code: string, filters: Record<string, string>) => ["judgment-log", code, filters] as const,
  members: (code: string) => ["members", code] as const,
  accessRequests: (code: string) => ["access-requests", code] as const,
  batches: (code: string) => ["batches", code] as const,
};

export const useMe = () => useQuery({ queryKey: qk.me, queryFn: () => api<Me>("/api/me"), staleTime: 300_000 });
export const useProjects = () =>
  useQuery({ queryKey: qk.projects, queryFn: () => api<ProjectSummary[]>("/api/projects"), staleTime: 300_000 });
export const useMeta = (code: string) =>
  useQuery({ queryKey: qk.meta(code), queryFn: () => api<ProjectMeta>(`/api/projects/${code}/meta`), staleTime: Infinity });

export function useItems(code: string, server: Record<string, string>) {
  const qs = new URLSearchParams(server).toString();
  return useQuery({
    queryKey: qk.items(code, server),
    queryFn: () => api<ItemsResponse>(`/api/projects/${code}/items${qs ? `?${qs}` : ""}`),
    placeholderData: keepPreviousData,
    refetchInterval: 90_000, // 화면을 켜 둔 동안 다른 사람의 판정 반영
  });
}

/** 대시보드형 프로젝트 화면 데이터 (판정이 없어 자동 재조회하지 않는다) */
export function useDashboard(code: string, server: Record<string, string>) {
  const qs = new URLSearchParams(server).toString();
  return useQuery({
    queryKey: qk.dashboard(code, server),
    queryFn: () => api<Dashboard>(`/api/projects/${code}/dashboard${qs ? `?${qs}` : ""}`),
    placeholderData: keepPreviousData,
    staleTime: 300_000,
  });
}

const detailFn = (code: string, key: string) => () =>
  api<ItemDetail>(`/api/projects/${code}/items/detail?key=${encodeURIComponent(key)}`);

export const useItemDetail = (code: string, key: string | null) =>
  useQuery({ queryKey: qk.detail(code, key ?? ""), queryFn: detailFn(code, key ?? ""), enabled: !!key, staleTime: 60_000 });

/** 다음 항목 미리 받기: 판정하는 동안 다음 팝업 데이터를 받아 둔다. */
export function usePrefetchDetail(code: string) {
  const qc = useQueryClient();
  return (key: string | null | undefined) => {
    if (key) void qc.prefetchQuery({ queryKey: qk.detail(code, key), queryFn: detailFn(code, key), staleTime: 60_000 });
  };
}

export const useHistory = (code: string, key: string | null) =>
  useQuery({
    queryKey: qk.history(code, key ?? ""),
    queryFn: () => api<HistoryEvent[]>(`/api/projects/${code}/judgments/history?key=${encodeURIComponent(key ?? "")}`),
    enabled: !!key,
  });

export function useSaveJudgment(code: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SaveJudgmentIn) => api<JudgmentState>(`/api/projects/${code}/judgments`, { json: body }),
    onSuccess: (state, body) => {
      // 리스트의 해당 행만 갱신 (전체 재조회 없이)
      qc.setQueriesData<ItemsResponse>({ queryKey: ["items", code] }, (old) => {
        if (!old) return old;
        const rows = old.rows.map((r) => (r.target_key === body.key ? { ...r, judgment: state, _justJudged: Date.now() } : r));
        // 요약(미판정·결과별 건수)도 바뀐 행 기준으로 다시 센다
        const by_code: Record<string, number> = {};
        for (const r of rows) if (r.judgment) by_code[r.judgment.result_code] = (by_code[r.judgment.result_code] ?? 0) + 1;
        const unjudged = rows.filter((r) => !r.judgment).length;
        return { ...old, rows, summary: { ...old.summary, unjudged, by_code } };
      });
      qc.setQueryData<ItemDetail>(qk.detail(code, body.key), (old) => (old ? { ...old, judgment: state, version: state.version } : old));
      // 판정 단계가 있는 프로젝트: 최종 상태 등 단계별 판정으로 계산한 컬럼이 바뀌므로 목록을 다시 받는다 (서버 캐시라 가볍다)
      const lists = qc.getQueriesData<ItemsResponse>({ queryKey: ["items", code] });
      if (lists.some(([, d]) => d?.rows[0]?.stage_judgments !== undefined)) void qc.invalidateQueries({ queryKey: ["items", code] });
      void qc.invalidateQueries({ queryKey: qk.history(code, body.key) });
    },
  });
}

export async function savePreference(scope: string, key: string, value: unknown) {
  await api(`/api/preferences/${scope}/${key}`, { method: "PUT", json: { value } });
}

/** 개인 설정 하나 (/api/preferences). 저장한 적 없으면 null */
export const usePreference = <T,>(scope: string, key: string, enabled = true) =>
  useQuery({
    queryKey: ["preference", scope, key],
    queryFn: () => api<{ value: T | null }>(`/api/preferences/${scope}/${key}`).then((r) => r.value),
    staleTime: Infinity,
    enabled,
  });

/** 개인 설정 저장 + 화면 캐시 즉시 반영 (저장 실패는 화면 동작을 막지 않는다) */
export function useSetPreference<T>(scope: string, key: string) {
  const qc = useQueryClient();
  return useCallback((value: T) => {
    qc.setQueryData(["preference", scope, key], value);
    void savePreference(scope, key, value).catch(() => undefined);
  }, [qc, scope, key]);
}

// ---------------------------------------------------------------- 판정 이력 탭·설정 탭 (docs/ui-preview.md의 API 제안)
export function useJudgmentLog(code: string, filters: Record<string, string>) {
  const qs = new URLSearchParams(filters).toString();
  return useQuery({
    queryKey: qk.judgmentLog(code, filters),
    queryFn: () => api<JudgmentLogRow[]>(`/api/projects/${code}/judgments${qs ? `?${qs}` : ""}`),
    placeholderData: keepPreviousData,
  });
}

export const useMembers = (code: string) =>
  useQuery({ queryKey: qk.members(code), queryFn: () => api<Member[]>(`/api/projects/${code}/members`) });

export const useAccessRequests = (code: string) =>
  useQuery({
    queryKey: qk.accessRequests(code),
    queryFn: () => api<AccessRequestRow[]>(`/api/projects/${code}/access-requests?status=pending`),
  });

export const useBatches = (code: string) =>
  useQuery({
    queryKey: qk.batches(code),
    queryFn: () => api<BatchJobStatus[]>(`/api/projects/${code}/batches`),
    refetchInterval: 15_000, // 재실행 요청 후 진행 상태 확인
  });

/** 설정 탭의 변경 요청. 성공하면 관련 목록을 다시 받는다. */
export function useProjectAdmin(code: string) {
  const qc = useQueryClient();
  const refresh = (...keys: (readonly unknown[])[]) => () => {
    for (const k of keys) void qc.invalidateQueries({ queryKey: k });
  };
  return {
    decide: useMutation({
      mutationFn: ({ id, decision }: { id: number; decision: "approved" | "rejected" }) =>
        api(`/api/projects/${code}/access-requests/${id}/decide`, { json: { decision } }),
      onSuccess: refresh(qk.accessRequests(code), qk.members(code)),
    }),
    setRole: useMutation({
      mutationFn: ({ empNo, role }: { empNo: string; role: Role }) =>
        api(`/api/projects/${code}/members/${empNo}`, { method: "PUT", json: { role } }),
      onSuccess: refresh(qk.members(code)),
    }),
    remove: useMutation({
      mutationFn: (empNo: string) => api(`/api/projects/${code}/members/${empNo}`, { method: "DELETE" }),
      onSuccess: refresh(qk.members(code)),
    }),
    rerun: useMutation({
      mutationFn: ({ job, date_from, date_to }: { job: string; date_from?: string; date_to?: string }) =>
        api(`/api/projects/${code}/batches/${job}/rerun`, { json: { date_from, date_to } }),
      onSuccess: refresh(qk.batches(code)),
    }),
  };
}

// ---------------------------------------------------------------- 관리자 화면 (/api/admin, 포털 관리자만)
const adminKey = (...k: unknown[]) => ["admin", ...k] as const;

export const useAdminUsers = () => useQuery({ queryKey: adminKey("users"), queryFn: () => api<AdminUser[]>("/api/admin/users") });
export const useAdminProjects = () =>
  useQuery({ queryKey: adminKey("projects"), queryFn: () => api<AdminProject[]>("/api/admin/projects") });
export const useAdminBatchRuns = (status?: string) =>
  useQuery({
    queryKey: adminKey("batch-runs", status ?? ""),
    queryFn: () => api<AdminBatchRun[]>(`/api/admin/batch-runs?limit=50${status ? `&status=${status}` : ""}`),
    refetchInterval: 60_000,
  });
export const useAdminUsage = (days: number) =>
  useQuery({ queryKey: adminKey("usage", days), queryFn: () => api<AdminUsage[]>(`/api/admin/usage?days=${days}`) });
export const useConnectorHealth = () =>
  useQuery({ queryKey: adminKey("connectors"), queryFn: () => api<ConnectorHealth[]>("/api/admin/connectors"), refetchInterval: 60_000 });
export function useAuditLogs(filters: Record<string, string>) {
  const qs = new URLSearchParams({ limit: "300", ...filters }).toString();
  return useQuery({
    queryKey: adminKey("audit", filters),
    queryFn: () => api<AuditLogRow[]>(`/api/admin/audit-logs?${qs}`),
    placeholderData: keepPreviousData,
  });
}

/** 사용자 관리 변경. 성공하면 사용자 목록과 감사 로그를 다시 받는다. */
export function useAdminUserActions() {
  const qc = useQueryClient();
  const onSuccess = () => {
    void qc.invalidateQueries({ queryKey: adminKey("users") });
    void qc.invalidateQueries({ queryKey: adminKey("audit") });
  };
  return {
    setAdmin: useMutation({
      mutationFn: ({ empNo, value }: { empNo: string; value: boolean }) =>
        api(`/api/admin/users/${empNo}/admin`, { method: "PUT", json: { is_admin: value } }),
      onSuccess,
    }),
    setActive: useMutation({
      mutationFn: ({ empNo, value }: { empNo: string; value: boolean }) =>
        api(`/api/admin/users/${empNo}/active`, { method: "PUT", json: { is_active: value } }),
      onSuccess,
    }),
    logout: useMutation({
      mutationFn: (empNo: string) => api(`/api/admin/users/${empNo}/logout`, { json: {} }),
      onSuccess,
    }),
  };
}

// ---------------------------------------------------------------- 공지사항·VOC (app/core/board.py)
export const useNotices = () =>
  useQuery({ queryKey: ["notices"], queryFn: () => api<Notice[]>("/api/notices"), staleTime: 60_000 });

/** 공지 작성·수정·내림 (관리자) */
export function useNoticeActions() {
  const qc = useQueryClient();
  const onSuccess = () => {
    void qc.invalidateQueries({ queryKey: ["notices"] });
    void qc.invalidateQueries({ queryKey: adminKey("audit") });
  };
  return {
    create: useMutation({ mutationFn: (body: NoticeIn) => api<Notice>("/api/admin/notices", { json: body }), onSuccess }),
    update: useMutation({
      mutationFn: ({ id, body }: { id: number; body: NoticeIn }) => api(`/api/admin/notices/${id}`, { method: "PUT", json: body }),
      onSuccess,
    }),
    remove: useMutation({ mutationFn: (id: number) => api(`/api/admin/notices/${id}`, { method: "DELETE" }), onSuccess }),
  };
}

/** VOC 목록. codes를 주면 그 메뉴들만(메뉴 묶음 VOC), 없으면 권한 있는 모든 프로젝트(전체 VOC, 관리자는 전부). */
export const useVocs = (codes?: string[]) => {
  const project = codes?.join(",") ?? "";
  return useQuery({
    queryKey: ["vocs", project || "all"],
    queryFn: () => api<Voc[]>(`/api/vocs${project ? `?project=${encodeURIComponent(project)}` : ""}`),
  });
};

/** VOC 올리기(그 메뉴의 멤버), 상태·답변(그 메뉴의 담당자·관리자). 어느 화면의 VOC 목록이든 같이 갱신한다. */
export function useVocActions() {
  const qc = useQueryClient();
  const onSuccess = () => void qc.invalidateQueries({ queryKey: ["vocs"] });
  return {
    create: useMutation({
      mutationFn: ({ project, body }: { project: string; body: VocIn }) => api(`/api/projects/${project}/vocs`, { json: body }),
      onSuccess,
    }),
    update: useMutation({
      mutationFn: ({ project, id, body }: { project: string; id: number; body: VocUpdateIn }) =>
        api(`/api/projects/${project}/vocs/${id}`, { method: "PUT", json: body }),
      onSuccess,
    }),
  };
}
