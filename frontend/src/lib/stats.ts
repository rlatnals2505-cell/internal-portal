// 통계 요약표용 계산. 숫자가 아닌 값(null, NaN)은 뺀다.
// 폐쇄망이라 통계 패키지를 따로 넣지 않고 필요한 것만 구현한다 (Welch t-test, t 분포 p 값).

export interface Stat { n: number; mean: number; sd: number; min: number; max: number; range: number }

/** 개수, 평균, 표본 표준편차(n-1), 최소, 최대, 범위. 값이 없으면 NaN */
export function summarize(values: unknown[]): Stat {
  const v = values.filter((x): x is number => typeof x === "number" && Number.isFinite(x));
  const n = v.length;
  if (!n) return { n, mean: NaN, sd: NaN, min: NaN, max: NaN, range: NaN };
  let sum = 0;
  let min = Infinity;
  let max = -Infinity;
  for (const x of v) {
    sum += x;
    if (x < min) min = x;
    if (x > max) max = x;
  }
  const mean = sum / n;
  const sd = n > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : NaN;
  return { n, mean, sd, min, max, range: max - min };
}

export interface TTest { t: number; df: number; p: number }

/** Welch t-test (양측, 두 구간 분산이 달라도 된다). 비교할 수 없으면 null */
export function welchTTest(a: Stat, b: Stat): TTest | null {
  if (a.n < 2 || b.n < 2) return null;
  const va = a.sd ** 2 / a.n;
  const vb = b.sd ** 2 / b.n;
  const se2 = va + vb;
  if (!(se2 > 0)) return null;
  const t = (b.mean - a.mean) / Math.sqrt(se2);
  const df = se2 ** 2 / (va ** 2 / (a.n - 1) + vb ** 2 / (b.n - 1));
  return { t, df, p: tTwoSidedP(t, df) };
}

/** Student t 분포 양측 p 값 = I_{df/(df+t²)}(df/2, 1/2) */
export function tTwoSidedP(t: number, df: number): number {
  if (!Number.isFinite(t)) return 0;
  return Math.min(1, Math.max(0, incBeta(df / (df + t * t), df / 2, 0.5)));
}

// ln Γ(x), Lanczos 근사 (x > 0)
function lnGamma(x: number): number {
  const c = [76.1800917294715, -86.5053203294168, 24.0140982408309, -1.23173957245016,
    0.120865097386618e-2, -0.5395239384953e-5];
  let y = x;
  const tmp = x + 5.5 - (x + 0.5) * Math.log(x + 5.5);
  let ser = 1.00000000019;
  for (const ci of c) ser += ci / ++y;
  return -tmp + Math.log((Math.sqrt(2 * Math.PI) * ser) / x);
}

// 정규화 불완전 베타 함수 I_x(a, b) (연분수 전개)
function incBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? (front * betaCf(x, a, b)) / a : 1 - (front * betaCf(1 - x, b, a)) / b;
}

function betaCf(x: number, a: number, b: number): number {
  const TINY = 1e-300;
  let c = 1;
  let d = 1 - ((a + b) * x) / (a + 1);
  if (Math.abs(d) < TINY) d = TINY;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 300; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((a + m2 - 1) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < TINY) d = TINY; d = 1 / d;
    c = 1 + aa / c; if (Math.abs(c) < TINY) c = TINY;
    h *= d * c;
    aa = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + m2 + 1));
    d = 1 + aa * d; if (Math.abs(d) < TINY) d = TINY; d = 1 / d;
    c = 1 + aa / c; if (Math.abs(c) < TINY) c = TINY;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-12) break;
  }
  return h;
}

/** 값 크기에 따라 소수 자리를 정한다 (유효숫자 약 4자리). 값이 없으면 "-" */
export function fmtStat(v: number | null): string {
  if (v == null || !Number.isFinite(v)) return "-";
  const a = Math.abs(v);
  if (a >= 1000) return v.toFixed(0);
  if (a >= 100) return v.toFixed(1);
  if (a >= 1) return v.toFixed(2);
  return a === 0 ? "0" : v.toPrecision(3);
}

/** p 값 표시: 0.001 미만은 "<0.001" */
export function fmtP(p: number | null): string {
  if (p == null || !Number.isFinite(p)) return "-";
  return p < 0.001 ? "<0.001" : p.toFixed(3);
}
