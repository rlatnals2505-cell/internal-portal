// 변경점 '자동판정 정합성' 탭 (docs/decisions/change-point-auto-judgment.md 2단계).
// 판정 대상 리스트 API에 최종판정과 자동판정(auto_result, auto_fail_params)이 함께 있어 브라우저에서 센다.
// - 자동판정(Pass/Fail) × 최종판정(result_codes) 표: 칸을 누르면 그 조건의 판정 대상 목록으로 간다
// - 미검(자동 Pass인데 최종 이상 있음)이 가장 중요하다. 3단계(Fail만 확인) 전환 조건도 여기서 본다
// - 파라미터별 Fail 횟수와 그중 최종 '이상 없음'(과검): 기준값 조정 후보를 찾는다
// - 단계 선택: Inline(Response·Defect) / 수율. 단계마다 자동판정과 그 단계의 판정을 비교한다
import { Link } from "react-router-dom";
import clsx from "clsx";
import ErrorState from "@/components/common/ErrorState";
import PageHeader from "@/components/common/PageHeader";
import { StatGroup, StatTile } from "@/components/common/StatTile";
import PageContainer from "@/components/layout/PageContainer";
import { PageSkeleton } from "@/components/ui/Skeleton";
import { EmptyState } from "@/components/ui/EmptyState";
import { useItems, useMeta } from "@/lib/queries";
import { defaultPeriod, useUrlState } from "@/lib/urlState";
import { useIsDark } from "@/lib/theme";
import type { ItemRow } from "@/lib/types";

const CODE = "change_point";
const ROUTE = "change-point";
const OK = "OK"; // 이상 없음
const NG = "NG"; // 이상 있음
const AUTO = ["Pass", "Fail"] as const; // 비교 대상 (데이터 부족·수집 중은 뺀다)
const PERIODS = [30, 60, 90];
const STAGES = [
  { code: "main", label: "Inline (Response·Defect)", tab: "judge" },
  { code: "yield", label: "수율", tab: "yield" },
] as const;
/** 3단계(팝업 Fail만 보기 기본) 전환 조건 초안: 결정 문서에서 현업과 확정 */
const MIN_JUDGED = 50;

export default function AutoJudgeReview() {
  const { get, set } = useUrlState();
  const days = PERIODS.includes(Number(get("days"))) ? Number(get("days")) : 60;
  const stage = STAGES.find((s) => s.code === get("stage")) ?? STAGES[0];
  const period = defaultPeriod(days);
  const meta = useMeta(CODE);
  const items = useItems(CODE, stage.code === "main" ? period : { ...period, stage: stage.code });
  const dark = useIsDark();

  if (meta.isError || items.isError) {
    return <PageContainer><ErrorState error={meta.error ?? items.error} onRetry={() => void items.refetch()} /></PageContainer>;
  }
  if (!meta.data || !items.data) return <PageContainer><PageSkeleton /></PageContainer>;

  const codes = meta.data.result_codes;
  const judged = items.data.rows.filter((r) => r.judgment && AUTO.includes(r.auto_result as (typeof AUTO)[number]));
  const count = (auto: string, code: string) => judged.filter((r) => r.auto_result === auto && r.judgment?.result_code === code).length;
  const missed = count("Pass", NG);
  const over = count("Fail", OK);
  const agree = count("Pass", OK) + count("Fail", NG);
  const decided = judged.filter((r) => r.judgment?.result_code !== "HOLD").length;
  const ready = judged.length >= MIN_JUDGED && missed === 0;
  const link = (auto: string, code: string) =>
    `/p/${ROUTE}/${stage.tab}?from=${period.from}&to=${period.to}&status=${code}&auto_result=${auto}`;

  return (
    <PageContainer gap="lg">
      <PageHeader overline="변경점 관리" title="자동판정 정합성"
        description="자동판정과 최종판정이 얼마나 맞는지 봅니다. 자동판정이 Pass인데 최종 '이상 있음'인 건(미검)이 없어야 Fail 파라미터만 확인하는 방식으로 바꿀 수 있습니다."
        aside={
          <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1" role="group" aria-label="판정 단계">
            {STAGES.map((st) => (
              <button key={st.code} aria-pressed={st.code === stage.code} onClick={() => set({ stage: st.code }, true)}
                className={clsx("rounded-md px-3 py-1.5", st.code === stage.code ? "bg-primary-subtle font-medium text-foreground" : "hover:text-foreground")}>
                {st.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1" role="group" aria-label="기간">
            {PERIODS.map((d) => (
              <button key={d} aria-pressed={d === days} onClick={() => set({ days: String(d) }, true)}
                className={clsx("rounded-md px-3 py-1.5", d === days ? "bg-primary-subtle font-medium text-foreground" : "hover:text-foreground")}>
                최근 {d}일
              </button>
            ))}
          </div>
          </div>
        } />

      <StatGroup label="정합성 요약" min={170}>
        <StatTile label="비교한 판정" value={judged.length} sub="자동 Pass·Fail이고 최종판정이 있는 건" />
        <StatTile label="일치율" value={decided ? `${Math.round((agree / decided) * 100)}%` : "-"} sub="재확인 제외" />
        <StatTile label="미검" value={missed} tone={missed > 0 ? "danger" : undefined} sub="자동 Pass · 최종 이상 있음" />
        <StatTile label="과검" value={over} sub="자동 Fail · 최종 이상 없음" />
      </StatGroup>

      {!judged.length ? (
        <div className="surface"><EmptyState title="이 기간에 비교할 판정이 없습니다." /></div>
      ) : (
        <>
          <section className="flex flex-col gap-3">
            <h2 className="text-base font-semibold">자동판정 × 최종판정</h2>
            <div className="surface overflow-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>자동판정 \ 최종판정</th>
                    {codes.map((c) => (
                      <th key={c.code} className="text-right">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="size-1.5 rounded-full" style={{ background: (dark ? c.color_dark : c.color) ?? undefined }} aria-hidden />
                          {c.label}
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {AUTO.map((a) => (
                    <tr key={a}>
                      <td className="font-medium">{a}</td>
                      {codes.map((c) => {
                        const n = count(a, c.code);
                        const bad = a === "Pass" && c.code === NG;
                        return (
                          <td key={c.code} className={clsx("tnum text-right", bad && n > 0 && "bg-danger-subtle font-semibold text-danger")}>
                            {n ? <Link className="underline decoration-border underline-offset-4 hover:decoration-primary" to={link(a, c.code)}>{n}</Link> : 0}
                            {bad && <span className="ml-1.5 text-xs font-normal text-muted-foreground">미검</span>}
                            {a === "Fail" && c.code === OK && <span className="ml-1.5 text-xs text-muted-foreground">과검</span>}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className={clsx("text-sm", ready ? "text-success" : "text-muted-foreground")}>
              {ready
                ? `전환 조건 충족: 판정 ${judged.length}건, 미검 0건. 'Fail만 확인'(3단계) 전환을 검토할 수 있습니다.`
                : `전환 조건(초안): 최근 판정 ${MIN_JUDGED}건 이상에서 미검 0건. 지금 ${judged.length}건, 미검 ${missed}건.`}
            </p>
          </section>

          <ParamTable rows={judged} />
        </>
      )}
    </PageContainer>
  );
}

/** 파라미터별: 자동 Fail 횟수, 그중 최종 '이상 없음'(과검). 과검 비율이 높은 파라미터는 기준값을 조정할 후보 */
function ParamTable({ rows }: { rows: ItemRow[] }) {
  const stat = new Map<string, { fail: number; over: number }>();
  for (const r of rows) {
    for (const p of String(r.auto_fail_params ?? "").split(",").map((s) => s.trim()).filter(Boolean)) {
      const s = stat.get(p) ?? { fail: 0, over: 0 };
      s.fail += 1;
      if (r.judgment?.result_code === OK) s.over += 1;
      stat.set(p, s);
    }
  }
  const list = [...stat.entries()].sort((a, b) => b[1].over - a[1].over || b[1].fail - a[1].fail);
  if (!list.length) return null;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-base font-semibold">파라미터별 Fail</h2>
      <div className="surface overflow-auto">
        <table className="data-table">
          <thead>
            <tr><th>파라미터</th><th className="text-right">자동 Fail</th><th className="text-right">그중 최종 이상 없음 (과검)</th><th className="text-right">과검 비율</th></tr>
          </thead>
          <tbody>
            {list.map(([p, s]) => (
              <tr key={p}>
                <td>{p}</td>
                <td className="tnum text-right">{s.fail}</td>
                <td className="tnum text-right">{s.over}</td>
                <td className="tnum text-right">{Math.round((s.over / s.fail) * 100)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-sm text-muted-foreground">과검 비율이 높은 파라미터는 기준값(config.py AUTO_JUDGE_OVERRIDES) 조정 후보입니다.</p>
    </section>
  );
}
