// 集团效应台账 · Group-Effect Signal Ledger — deterministic compute (TS port).
// Faithful port of osborn-studio-skill-hub/skills/signals/group-effect-ledger/scripts/ledger.mjs.
// Pure, offline, no deps. Same records + config ⇒ identical ledger.

export interface SignalRecord {
  code: string;
  name?: string;
  industry?: string;
  firstDate?: string | number;
  lastDate?: string | number;
  date?: string | number;
  signalCount?: number;
  up?: number;
  dc?: number;
  cg?: string;
  signalPrice?: number | null;
  signalMa20?: number | null;
  signalType?: string;
  currentPrice?: number | null;
  source?: string;
  upRank?: number | null;
  dcRank?: number | null;
  resonance?: string;
  position?: string;
  keywords?: string;
}

export interface LedgerConfig {
  strongUP: number; strongDC: number; midUP: number; midDC: number;
  staleCount: number; staleDays: number;
  reentryDeviationPct: number; reentryWindowDays: number; reentryMinGapDays: number;
  secondMinWashout: number; secondMaxFromHigh: number; secondMinGapDays: number;
  positionKeywords: string[]; signalFilter: string[];
  asOf?: string;
}

export const DEFAULT_CONFIG: LedgerConfig = {
  strongUP: 6, strongDC: 4, midUP: 4.5, midDC: 3,
  staleCount: 11, staleDays: 25,
  reentryDeviationPct: 0.02, reentryWindowDays: 60, reentryMinGapDays: 5,
  secondMinWashout: 0.08, secondMaxFromHigh: -0.03, secondMinGapDays: 5,
  positionKeywords: ["溢出补涨", "攻击独立", "核心旗舰", "锁仓中军", "全程重仓", "攻击先锋"],
  signalFilter: ["🎯 核心出击", "✅ 可以出击", "🔍 轻仓试探"],
};

export const L_STRONG = "💪 强信号";
export const L_MID = "💪 中信号";
export const L_WEAK = "📎 弱信号";
export type Level = typeof L_STRONG | typeof L_MID | typeof L_WEAK;

export interface Target {
  code: string; name: string; industry: string;
  firstDate: string; lastDate: string; signalCount: number;
  up: number; dc: number; cg: string;
  signalPrice: number | null; signalMa20: number | null; signalType: string;
  currentPrice: number | null; source: string;
  upRank: number | null; dcRank: number | null;
  resonance: string; position: string; keywords: string;
  level: Level; deviation: number | null; cumReturn: number | null;
  reentered: boolean; blindSpot: boolean;
  reentrySignal: string; blindFlag: string; trackStatus: string;
}

export interface Ledger {
  config: LedgerConfig;
  asOf: string;
  dashboard: {
    totalRecords: number; uniqueTargets: number;
    reenteredCount: number; aboveMa20Count: number; secondStartCount: number;
    strengthDist: { strong: number; mid: number; weak: number };
    sourceDist: Record<string, number>;
    asOf: string;
  };
  targets: Target[];
  strongZone: Target[];
  reentryMonitor: Target[];
  blindSpots: Target[];
  dailyLog: { date: string; newToday: number; reenteredToday: number; secondToday: number };
}

const num = (v: unknown, d = 0): number => {
  const n = typeof v === "string" ? parseFloat(v) : (v as number);
  return Number.isFinite(n) ? n : d;
};
const numN = (v: unknown): number | null => {
  const n = typeof v === "string" ? parseFloat(v) : (v as number);
  return Number.isFinite(n) ? n : null;
};
const ymd = (v: unknown): string => {
  const s = String(v ?? "").replace(/\D/g, "");
  return s.length >= 8 ? s.slice(0, 8) : s;
};
function daysBetween(a: string, b: string): number | null {
  const p = (s: string) => { s = ymd(s); return Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8)); };
  if (!ymd(a) || !ymd(b)) return null;
  return Math.round((p(b) - p(a)) / 864e5);
}

export function aggregate(records: SignalRecord[]): Target[] {
  const byCode = new Map<string, Target>();
  for (const r of records) {
    const code = String(r.code || "").trim();
    if (!code) continue;
    const fd = ymd(r.firstDate ?? r.date);
    const ld = ymd(r.lastDate ?? r.date ?? r.firstDate);
    const cnt = num(r.signalCount, 1) || 1;
    const cur = byCode.get(code);
    if (!cur) {
      byCode.set(code, {
        code, name: r.name || code, industry: r.industry || "未知",
        firstDate: fd, lastDate: ld, signalCount: cnt,
        up: num(r.up), dc: num(r.dc), cg: r.cg || "未知",
        signalPrice: numN(r.signalPrice), signalMa20: numN(r.signalMa20),
        signalType: r.signalType || "", currentPrice: numN(r.currentPrice),
        source: r.source || "", upRank: r.upRank ?? null, dcRank: r.dcRank ?? null,
        resonance: r.resonance || "", position: r.position || "", keywords: r.keywords || "",
        level: L_WEAK, deviation: null, cumReturn: null, reentered: false, blindSpot: false,
        reentrySignal: "⏳等待中", blindFlag: "✅有信号", trackStatus: "🟡观察中",
      });
    } else {
      cur.signalCount += cnt;
      if (fd && (!cur.firstDate || fd < cur.firstDate)) {
        cur.firstDate = fd; cur.up = num(r.up); cur.dc = num(r.dc);
        cur.signalPrice = numN(r.signalPrice); cur.signalMa20 = numN(r.signalMa20);
        cur.signalType = r.signalType || cur.signalType;
      }
      if (ld && (!cur.lastDate || ld > cur.lastDate)) {
        cur.lastDate = ld;
        if (r.currentPrice != null) cur.currentPrice = numN(r.currentPrice);
      }
      if (r.source && !cur.source.includes(r.source)) {
        cur.source = [cur.source, r.source].filter(Boolean).join("；");
      }
    }
  }
  return [...byCode.values()];
}

export function classifyLevel(t: Target, cfg: LedgerConfig, asOf: string): Level {
  const quiet = asOf && t.lastDate ? daysBetween(t.lastDate, asOf) : 0;
  if (t.signalCount > cfg.staleCount) return L_WEAK;
  if (quiet != null && quiet > cfg.staleDays) return L_WEAK;
  if (t.up >= cfg.strongUP && t.dc >= cfg.strongDC) return L_STRONG;
  if (t.up >= cfg.midUP && t.dc >= cfg.midDC) return L_MID;
  return L_WEAK;
}

export function isBlindSpot(t: Target): boolean {
  const s = t.source || "";
  return /UP_TOP3|DC_TOP3/.test(s) && !/共振|仓位/.test(s);
}

const deviation = (t: Target): number | null =>
  t.currentPrice != null && t.signalMa20 ? (t.currentPrice - t.signalMa20) / t.signalMa20 : null;
const cumReturn = (t: Target): number | null =>
  t.currentPrice != null && t.signalPrice ? (t.currentPrice - t.signalPrice) / t.signalPrice : null;

export function computeLedger(records: SignalRecord[], config: Partial<LedgerConfig> = {}): Ledger {
  const cfg: LedgerConfig = { ...DEFAULT_CONFIG, ...config };
  const agg = aggregate(records);
  const asOf = config.asOf ? ymd(config.asOf) : agg.reduce((m, t) => (t.lastDate > m ? t.lastDate : m), "");
  const targets = agg.map((t) => {
    const level = classifyLevel(t, cfg, asOf);
    const dev = deviation(t);
    const cum = cumReturn(t);
    const reentered = dev != null && Math.abs(dev) <= cfg.reentryDeviationPct;
    const blind = isBlindSpot(t);
    return {
      ...t, level, deviation: dev, cumReturn: cum, reentered, blindSpot: blind,
      reentrySignal: reentered ? "🔄已重返" : "⏳等待中",
      blindFlag: blind ? "⭐盲区挖掘" : "✅有信号",
      trackStatus: "🟡观察中",
    };
  });
  const dist = { [L_STRONG]: 0, [L_MID]: 0, [L_WEAK]: 0 } as Record<Level, number>;
  targets.forEach((t) => dist[t.level]++);
  const sources: Record<string, number> = {};
  targets.forEach((t) => { const k = (t.source || "未知").trim(); sources[k] = (sources[k] || 0) + 1; });
  const reentered = targets.filter((t) => t.reentered);
  const dashboard = {
    totalRecords: records.length, uniqueTargets: targets.length,
    reenteredCount: reentered.length, aboveMa20Count: 0, secondStartCount: 0,
    strengthDist: { strong: dist[L_STRONG], mid: dist[L_MID], weak: dist[L_WEAK] },
    sourceDist: sources, asOf,
  };
  const dailyLog = {
    date: asOf,
    newToday: targets.filter((t) => t.firstDate === asOf).length,
    reenteredToday: reentered.filter((t) => t.lastDate === asOf).length,
    secondToday: 0,
  };
  return {
    config: cfg, asOf, dashboard, targets,
    strongZone: targets.filter((t) => t.level === L_STRONG),
    reentryMonitor: targets.filter((t) => t.deviation != null && Math.abs(t.deviation) <= cfg.reentryDeviationPct * 3),
    blindSpots: targets.filter((t) => t.blindSpot),
    dailyLog,
  };
}
