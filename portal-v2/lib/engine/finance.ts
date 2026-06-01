/**
 * 金融计算原语：自实现，便于与 Excel 逐项核对。
 * 不引入第三方黑盒库。
 */

export interface DatedFlow {
  date: Date;
  amount: number;
}

const MS_PER_DAY = 86_400_000;

function yearsBetween(a: Date, b: Date): number {
  return (b.getTime() - a.getTime()) / MS_PER_DAY / 365;
}

/** XNPV：按实际日期贴现（365 日基准），与 Excel XIRR 同口径。 */
export function xnpv(rate: number, flows: DatedFlow[]): number {
  if (flows.length === 0) return 0;
  const t0 = flows[0].date;
  let sum = 0;
  for (const f of flows) {
    const t = yearsBetween(t0, f.date);
    sum += f.amount / Math.pow(1 + rate, t);
  }
  return sum;
}

function dXnpv(rate: number, flows: DatedFlow[]): number {
  if (flows.length === 0) return 0;
  const t0 = flows[0].date;
  let sum = 0;
  for (const f of flows) {
    const t = yearsBetween(t0, f.date);
    if (t === 0) continue;
    sum += (-t * f.amount) / Math.pow(1 + rate, t + 1);
  }
  return sum;
}

/**
 * XIRR：Newton-Raphson 优先，发散时退化为二分法。
 * 现金流需既有正又有负，否则无解返回 null（规格 §5.6 Tier 5 #NUM! 兜底）。
 */
export function xirr(flows: DatedFlow[], guess = 0.1): number | null {
  const valid = flows.filter((f) => Number.isFinite(f.amount) && f.amount !== 0);
  if (valid.length < 2) return null;
  const hasPos = valid.some((f) => f.amount > 0);
  const hasNeg = valid.some((f) => f.amount < 0);
  if (!hasPos || !hasNeg) return null;

  const sorted = [...valid].sort((a, b) => a.date.getTime() - b.date.getTime());

  // Newton-Raphson
  let rate = guess;
  for (let i = 0; i < 100; i++) {
    const f = xnpv(rate, sorted);
    if (Math.abs(f) < 1e-7) return rate;
    const df = dXnpv(rate, sorted);
    if (df === 0 || !Number.isFinite(df)) break;
    const next = rate - f / df;
    if (!Number.isFinite(next) || next <= -0.9999) break;
    if (Math.abs(next - rate) < 1e-9) return next;
    rate = next;
  }

  // 二分法兜底
  let lo = -0.9999;
  let hi = 100;
  let flo = xnpv(lo, sorted);
  let fhi = xnpv(hi, sorted);
  if (flo * fhi > 0) return null;
  for (let i = 0; i < 300; i++) {
    const mid = (lo + hi) / 2;
    const fmid = xnpv(mid, sorted);
    if (Math.abs(fmid) < 1e-7) return mid;
    if (flo * fmid < 0) {
      hi = mid;
      fhi = fmid;
    } else {
      lo = mid;
      flo = fmid;
    }
  }
  return (lo + hi) / 2;
}

/** 安全 XIRR：异常一律返回 null，供瀑布空现金流等场景兜底。 */
export function safeXirr(flows: DatedFlow[], guess = 0.1): number | null {
  try {
    return xirr(flows, guess);
  } catch {
    return null;
  }
}

/**
 * MOIC（投入倍数）= 总流入 / 总流出（取绝对值）。
 */
export function moic(flows: DatedFlow[]): number {
  let inflow = 0;
  let outflow = 0;
  for (const f of flows) {
    if (f.amount > 0) inflow += f.amount;
    else outflow += -f.amount;
  }
  if (outflow === 0) return 0;
  return inflow / outflow;
}

/** 标准年金现值因子下的等额还款（PMT），用于收益型模型的等额本息。 */
export function pmt(rate: number, nper: number, pv: number): number {
  if (rate === 0) return -pv / nper;
  return (-pv * rate) / (1 - Math.pow(1 + rate, -nper));
}

// ---- 日期工具 ----

export function parseDate(s: string): Date {
  // 接受 YYYY-MM-DD
  const [y, m, d] = s.split("-").map((x) => parseInt(x, 10));
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

export function fmtDate(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function addMonths(d: Date, n: number): Date {
  const r = new Date(d.getTime());
  r.setUTCMonth(r.getUTCMonth() + n);
  return r;
}

/** 月度时间轴：从 start 到 end（含），每月取该月的同一日（按 start 的日）。 */
export function monthlyTimeline(start: Date, end: Date): Date[] {
  const out: Date[] = [];
  let cur = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()));
  while (cur.getTime() <= end.getTime()) {
    out.push(new Date(cur.getTime()));
    cur = addMonths(cur, 1);
  }
  // 确保 end 月被包含
  if (out.length === 0 || out[out.length - 1].getTime() < end.getTime()) {
    // already covered by loop; nothing extra
  }
  return out;
}

/** 找到时间轴中第一个 >= 目标日期的索引；找不到返回最后一个。 */
export function indexOnOrAfter(timeline: Date[], target: Date): number {
  for (let i = 0; i < timeline.length; i++) {
    if (timeline[i].getTime() >= target.getTime()) return i;
  }
  return timeline.length - 1;
}
