// 판정 팝업: 화면 중앙 큰 팝업, 왼쪽 그래프(스크롤) + 오른쪽 고정 판정 영역.
// 배치 세부는 사내 기존 팝업 예시(docs/reference/judgment-popup)를 기준으로 맞춘다.
import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import clsx from "clsx";
import ChartCard from "@/components/common/ChartCard";
import ColorBySelector from "@/components/common/ColorBySelector";
import ErrorState from "@/components/common/ErrorState";
import StatusBadge from "@/components/common/StatusBadge";
import StatsTable from "@/components/common/StatsTable";
import DataAsOf from "@/components/common/DataAsOf";
import { usePopupCharts } from "@/components/common/chartStore";
import { AutoRowBar, AutoSummary, OnlyFailEmpty, OnlyFailToggle, autoRowId } from "@/components/common/AutoJudgment";
import { ApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useHistory, useItemDetail, usePreference, usePrefetchDetail, useSaveJudgment, useSetPreference } from "@/lib/queries";
import { useUrlState } from "@/lib/urlState";
import { useShortcuts } from "@/lib/useShortcuts";
import type { AutoJudgmentRow, ChartSpec, ColumnSpec, JudgmentState, ProjectMeta } from "@/lib/types";
import { Skeleton } from "@/components/ui/Skeleton";
import { useIsDark } from "@/lib/theme";

// 한 줄로 묶인 그래프의 너비 비율: 시간 추이(스캐터·선)는 넓게, 박스·요약표는 좁게
const ROW_HEIGHT = 300;
function rowWidth(c: ChartSpec): string {
  const fr = c.kind === "scatter" || c.kind === "line" || c.kind === "figure" ? 2 : c.kind === "stats" ? 1.7 : 1;
  return `minmax(0, ${fr}fr)`;
}

// 그래프 배치: row가 같은 그래프는 한 줄로 묶고(스캐터 + 박스처럼 나란히), row 없는 그래프는 순서대로 격자에 둔다
function chartBlocks(charts: ChartSpec[]): { row: string | null; charts: ChartSpec[] }[] {
  const blocks: { row: string | null; charts: ChartSpec[] }[] = [];
  for (const c of charts) {
    const row = c.row ?? null;
    const last = blocks[blocks.length - 1];
    const same = row ? blocks.find((b) => b.row === row) : last && last.row === null ? last : undefined;
    if (same) same.charts.push(c);
    else blocks.push({ row, charts: [c] });
  }
  return blocks;
}

// 팝업 제목: "PUB_NO=PUB-00003" → "PUB No PUB-00003" (목록 컬럼 이름이 있으면 그걸 쓴다).
// 판정 단계 키에 붙은 값(STAGE=YIELD)은 대상 필드가 아니라서 빼고, 단계 이름은 overline(meta.name)에 보인다.
function keyTitle(key: string, columns: ColumnSpec[], fields: string[]): string {
  const own = new Set(fields.map((f) => f.toUpperCase()));
  return key.split("|").filter((kv) => own.has(kv.split("=", 1)[0])).map((kv) => {
    const [k, v] = kv.split("=", 2);
    const label = columns.find((c) => c.name.toUpperCase() === k)?.label ?? k;
    return `${label} ${v ?? ""}`.trim();
  }).join(" / ");
}

interface Props {
  meta: ProjectMeta;
  currentKey: string;
  order: string[]; // 리스트의 현재 필터·정렬 순서
  canJudge: boolean;
  queryContext: Record<string, unknown>; // 판정 근거로 남길 화면 조회 조건
  onNavigate: (key: string | null) => void; // null이면 닫기
}

export default function JudgmentDialog({ meta, currentKey, order, canJudge, queryContext, onNavigate }: Props) {
  const dark = useIsDark();
  const detail = useItemDetail(meta.code, currentKey);
  const history = useHistory(meta.code, currentKey);
  const save = useSaveJudgment(meta.code);
  const prefetch = usePrefetchDetail(meta.code);
  const resetCharts = usePopupCharts((s) => s.reset);

  // 자동판정 'Fail만 보기': URL(only_fail) > 개인 설정(<project>/only_fail) > 프로젝트 기본값(auto_judge_focus)
  const auto = detail.data?.auto_judgment ?? null;
  const { get: getUrl, set: setUrl } = useUrlState();
  const onlyFailPref = usePreference<boolean>(meta.code, "only_fail", auto != null);
  const saveOnlyFail = useSetPreference<boolean>(meta.code, "only_fail");
  const urlOnlyFail = getUrl("only_fail");
  const onlyFail = auto != null
    && (urlOnlyFail != null ? urlOnlyFail === "1" : onlyFailPref.data ?? meta.auto_judge_focus ?? false);
  const setOnlyFail = useCallback((on: boolean) => {
    setUrl({ only_fail: on ? "1" : "0" }, true);
    saveOnlyFail(on);
  }, [setUrl, saveOnlyFail]);
  const autoRows = useMemo(() => new Map<string, AutoJudgmentRow>((auto?.rows ?? []).map((r) => [r.row, r])), [auto]);

  const idx = order.indexOf(currentKey);
  const prevKey = idx > 0 ? order[idx - 1] : null;
  const nextKey = idx >= 0 && idx < order.length - 1 ? order[idx + 1] : null;

  const [result, setResult] = useState<string | null>(null);
  const [comment, setComment] = useState("");
  const [conflict, setConflict] = useState<JudgmentState | null>(null);
  const [saveError, setSaveError] = useState<unknown>(null);

  // 항목이 바뀌면 폼을 현재 판정으로 초기화
  useEffect(() => {
    setResult(detail.data?.judgment?.result_code ?? null);
    setComment(detail.data?.judgment?.comment ?? "");
    setConflict(null);
    setSaveError(null);
  }, [currentKey, detail.data?.judgment]);

  // 팝업을 열 때마다 범례 기준은 프로젝트 기본값으로 시작
  useEffect(() => {
    resetCharts(meta.default_color_by || null);
    return () => resetCharts(null);
  }, [meta.default_color_by, resetCharts]);

  // 다음 항목 미리 받기
  useEffect(() => {
    if (detail.isSuccess) prefetch(nextKey);
  }, [detail.isSuccess, nextKey, prefetch]);

  const dirty = (result ?? null) !== (detail.data?.judgment?.result_code ?? null)
    || comment !== (detail.data?.judgment?.comment ?? "");

  const go = useCallback((key: string | null) => {
    if (dirty && !window.confirm("저장하지 않은 판정이 있습니다. 이동할까요?")) return;
    onNavigate(key);
  }, [dirty, onNavigate]);

  const submit = useCallback(async (andNext: boolean) => {
    if (!canJudge || !result || !detail.data) return;
    setSaveError(null);
    try {
      await save.mutateAsync({
        key: currentKey, result_code: result, comment: comment || null,
        expected_version: detail.data.version, query_context: queryContext,
      });
      if (andNext) onNavigate(nextKey);
    } catch (e) {
      if (e instanceof ApiError && e.code === "JUDGMENT_CONFLICT") {
        setConflict((e.detail.latest as JudgmentState) ?? null);
        void detail.refetch();
      } else {
        setSaveError(e); // 권한·서버 오류 등: 저장되지 않았음을 반드시 보여 준다
      }
    }
  }, [canJudge, result, detail, save, currentKey, comment, queryContext, onNavigate, nextKey]);

  const shortcuts = useMemo(() => {
    const map: Record<string, () => void> = {
      Escape: () => go(null),
      ArrowLeft: () => prevKey && go(prevKey),
      ArrowRight: () => nextKey && go(nextKey),
      "Ctrl+Enter": () => void submit(true),
    };
    if (auto) { map.f = () => setOnlyFail(!onlyFail); map.F = map.f; }
    meta.result_codes.forEach((c, i) => { map[String(i + 1)] = () => canJudge && setResult(c.code); });
    return map;
  }, [go, prevKey, nextKey, submit, meta.result_codes, canJudge, auto, onlyFail, setOnlyFail]);
  useShortcuts(shortcuts);

  // 점에 마우스를 올리면 보여 줄 값: 항목 키 + LOT·Wafer (데이터에 있는 것만)
  const hoverFieldsFor = (c: ChartSpec) => {
    const data = c.data_ref ? detail.data?.datasets[c.data_ref] : undefined;
    return [...new Set([...meta.target_key_fields, "lot", "wafer"])].filter((f) => data?.[f]);
  };

  const grouped = useMemo(() => {
    const m = new Map<string, ChartSpec[]>();
    for (const c of detail.data?.charts ?? []) {
      // Fail만 보기: 자동판정 줄 중 Fail이 아닌 줄을 뺀다 (자동판정이 없는 그래프는 그대로)
      if (onlyFail && c.row && autoRows.has(c.row) && autoRows.get(c.row)?.result !== "FAIL") continue;
      const g = c.group ?? "";
      m.set(g, [...(m.get(g) ?? []), c]);
    }
    return [...m.entries()];
  }, [detail.data?.charts, onlyFail, autoRows]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-overlay" role="dialog" aria-modal>
      <div className="flex h-[94vh] w-[94vw] flex-col overflow-hidden rounded-lg border border-border bg-background shadow-dialog">
        {/* 헤더 */}
        <div className="flex h-16 shrink-0 items-center gap-4 border-b border-border bg-surface px-6">
          <div className="min-w-0">
            <p className="overline">{meta.name}</p>
            <p className="truncate text-lg font-medium tracking-[-0.01em]">{keyTitle(currentKey, meta.columns, meta.target_key_fields)}</p>
          </div>
          <DataAsOf value={detail.data?.data_as_of} />
          <div className="mx-auto flex items-center gap-1 text-sm">
            <button disabled={!prevKey} onClick={() => go(prevKey)} aria-label="이전 항목" className="btn-ghost disabled:opacity-30">
              <ChevronLeft size={18} strokeWidth={1.5} />
            </button>
            <span className="tnum min-w-16 text-center text-muted-foreground">
              <span className="text-foreground">{idx + 1}</span> / {order.length}
            </span>
            <button disabled={!nextKey} onClick={() => go(nextKey)} aria-label="다음 항목" className="btn-ghost disabled:opacity-30">
              <ChevronRight size={18} strokeWidth={1.5} />
            </button>
          </div>
          <button className="btn-ghost" onClick={() => go(null)} aria-label="닫기"><X size={18} strokeWidth={1.5} /></button>
        </div>

        <div className="flex min-h-0 flex-1">
          {/* 그래프 영역 (스크롤) */}
          <div className="min-w-0 flex-1 overflow-y-auto px-6 pb-6">
            {/* 범례 기준 줄과 그룹 제목은 스크롤해도 위에 고정 (그룹 제목은 이 줄 높이 h-12 바로 아래) */}
            <div className="sticky top-0 z-20 -mx-6 flex h-12 items-center gap-4 bg-background px-6">
              <ColorBySelector options={meta.color_by} labels={{
                ...Object.fromEntries(meta.columns.map((c) => [c.name, c.label])), ...meta.color_by_labels,
              }} />
              {auto && <OnlyFailToggle on={onlyFail} auto={auto} onChange={setOnlyFail} />}
            </div>
            {auto && onlyFail && auto.fail_count === 0 && <OnlyFailEmpty auto={auto} onShowAll={() => setOnlyFail(false)} />}
            {detail.isError && <ErrorState error={detail.error} onRetry={() => void detail.refetch()} />}
            {detail.isPending && <Skeleton className="h-72" />}
            {grouped.map(([group, charts]) => (
              <section key={group} className="mb-4">
                {group && (
                  <h3 className="overline sticky top-12 z-10 -mx-6 mb-4 border-b border-border bg-background px-6 pb-3">
                    {group}
                  </h3>
                )}
                {chartBlocks(charts).map((block, bi) => {
                  const autoRow = block.row ? autoRows.get(block.row) : undefined;
                  // 자동판정이 있는 줄: 위에 배지, 요약의 Fail 목록에서 누르면 이 위치로 스크롤 (고정 제목 높이만큼 띄움)
                  return (
                    <div key={block.row ?? bi} id={autoRow ? autoRowId(autoRow.row) : undefined} className="scroll-mt-28">
                      {autoRow && <AutoRowBar key={`${currentKey}:${autoRow.row}`} row={autoRow} />}
                      <div className={clsx("mb-3 grid gap-3", !block.row && "grid-cols-2 2xl:grid-cols-3")}
                        style={block.row ? { gridTemplateColumns: block.charts.map(rowWidth).join(" ") } : undefined}>
                        {block.charts.map((c) => {
                          const data = c.data_ref ? detail.data?.datasets[c.data_ref] ?? null : null;
                          const height = block.row ? ROW_HEIGHT : undefined;
                          return c.kind === "stats"
                            ? <StatsTable key={`${currentKey}:${c.id}`} chart={c} data={data} height={height} />
                            : <ChartCard key={`${currentKey}:${c.id}`} chart={c} data={data} height={height}
                                hoverFields={hoverFieldsFor(c)} />;
                        })}
                      </div>
                    </div>
                  );
                })}
              </section>
            ))}
          </div>

          {/* 판정 영역 (오른쪽 고정) */}
          <aside className="flex w-[340px] shrink-0 flex-col gap-4 border-l border-border bg-surface p-5">
            {auto && <AutoSummary key={currentKey} auto={auto} />}
            <h3 className="overline">판정</h3>
            {conflict && (
              <div role="alert" className="rounded-md border border-warning/30 bg-warning-subtle p-3 text-sm">
                다른 사용자가 먼저 판정했습니다: <StatusBadge code={conflict.result_code} codes={meta.result_codes} />{" "}
                ({conflict.judged_by_name}). 최신 내용을 확인하고 다시 저장하세요.
              </div>
            )}
            <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${meta.result_codes.length}, minmax(0, 1fr))` }}>
              {meta.result_codes.map((c, i) => {
                // 판정 색(result_codes)으로: 선택 = 색으로 채움, 미선택 = 색 점 + 글자. 색이 없으면 강조색
                const color = (dark ? c.color_dark : c.color) ?? "var(--primary)";
                const on = result === c.code;
                return (
                  <button key={c.code} disabled={!canJudge} onClick={() => setResult(c.code)} aria-pressed={on}
                    style={on ? { background: color, borderColor: color } : undefined}
                    className={clsx("flex h-11 items-center justify-center gap-1.5 rounded-md border px-2 text-sm font-semibold disabled:opacity-50",
                      on ? "text-surface" : "border-border-strong bg-surface text-foreground hover:bg-muted")}>
                    <span className="size-1.5 shrink-0 rounded-full" style={{ background: on ? "var(--surface)" : color }} aria-hidden />
                    <span className="truncate">{c.label}</span>
                    <kbd className="tnum font-sans text-xs font-medium opacity-70">{i + 1}</kbd>
                  </button>
                );
              })}
            </div>
            <textarea className="field h-28 resize-none py-2 leading-relaxed" placeholder="코멘트 (선택)"
              value={comment} disabled={!canJudge} onChange={(e) => setComment(e.target.value)} />

            <div className="min-h-0 flex-1 overflow-y-auto text-sm">
              <p className="field-label mb-2">판정 이력</p>
              {(history.data ?? []).map((h) => (
                <div key={h.version} className="flex items-center gap-3 border-b border-border py-2 last:border-b-0">
                  <span className="tnum text-xs text-muted-foreground">{formatDateTime(h.judged_at)}</span>
                  <StatusBadge code={h.result_code} codes={meta.result_codes} />
                  <span className="ml-auto text-xs">{h.judged_by_name}</span>
                </div>
              ))}
              {history.data?.length === 0 && <p className="text-xs text-muted-foreground">이력 없음</p>}
            </div>

            {saveError != null && <ErrorState error={saveError} />}
            {canJudge ? (
              <div className="flex gap-2">
                <button className="btn h-10 flex-1" disabled={!result || save.isPending}
                  onClick={() => void submit(false)}>저장</button>
                <button className="btn btn-primary h-10 flex-1" disabled={!result || save.isPending}
                  onClick={() => void submit(true)}>저장 후 다음</button>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">조회 권한만 있습니다. 판정하려면 judge 권한을 요청하세요.</p>
            )}
            <p className="text-xs leading-relaxed text-muted-foreground">단축키: 1~{meta.result_codes.length} 판정, Ctrl+Enter 저장 후 다음, ←/→ 이동, Esc 닫기{auto ? ", F Fail만 보기" : ""}</p>
          </aside>
        </div>
      </div>
    </div>
  );
}
