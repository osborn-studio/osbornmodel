"use client";

import { useMemo, useState } from "react";
import {
  computeLedger,
  DEFAULT_CONFIG,
  L_STRONG,
  L_MID,
  type SignalRecord,
  type LedgerConfig,
  type Target,
  type Level,
} from "@/lib/signals/groupEffectLedger";
import sample from "@/lib/signals/sample-records.json";

const ACCENT = "#b03a5b";

/* ════════════════════════ 格式化 ════════════════════════ */
function pct(v: number | null | undefined, digits = 1): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return `${(v * 100).toFixed(digits)}%`;
}
function fmtDate(v: string | undefined): string {
  const s = String(v ?? "").replace(/\D/g, "");
  if (s.length < 8) return s || "—";
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
}
function num(v: number | null | undefined, digits = 2): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/* 等级配色（强 绿 / 中 琥珀 / 弱 灰）。 */
function levelColor(level: Level): { fg: string; bg: string } {
  if (level === L_STRONG) return { fg: "#1f7a4d", bg: "rgba(31,122,77,.1)" };
  if (level === L_MID) return { fg: "#9a6a12", bg: "rgba(196,154,58,.14)" };
  return { fg: "#5f6c82", bg: "var(--border-soft)" };
}

type TabKey = "strong" | "reentry" | "blind" | "all" | "daily";

/* ════════════════════════ 主组件 ════════════════════════ */
export default function GroupEffectLedger() {
  const [records, setRecords] = useState<SignalRecord[]>(sample as SignalRecord[]);
  const [config, setConfig] = useState<Partial<LedgerConfig>>({});
  const [raw, setRaw] = useState("");
  const [parseError, setParseError] = useState("");
  const [tab, setTab] = useState<TabKey>("strong");

  const ledger = useMemo(() => computeLedger(records, config), [records, config]);
  const d = ledger.dashboard;

  function applyJSON() {
    const text = raw.trim();
    if (!text) {
      setParseError("请粘贴 JSON 记录数组。");
      return;
    }
    try {
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed)) {
        setParseError("JSON 必须是记录数组（[]）。");
        return;
      }
      setParseError("");
      setRecords(parsed as SignalRecord[]);
    } catch (e) {
      setParseError(`JSON 解析失败：${(e as Error).message}`);
    }
  }
  function useSample() {
    setRaw("");
    setParseError("");
    setRecords(sample as SignalRecord[]);
    setConfig({});
  }
  function setCfg(key: keyof LedgerConfig, v: string) {
    const n = parseFloat(v);
    setConfig((c) => ({ ...c, [key]: Number.isFinite(n) ? n : (DEFAULT_CONFIG[key] as number) }));
  }
  const cfgVal = (key: keyof LedgerConfig): number =>
    (config[key] as number | undefined) ?? (DEFAULT_CONFIG[key] as number);

  // 来源分布（按数量降序，取前 8）。
  const sources = Object.entries(d.sourceDist)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);
  const maxSource = Math.max(...sources.map(([, n]) => n), 1);

  const dist = d.strengthDist;
  const distTotal = Math.max(dist.strong + dist.mid + dist.weak, 1);

  return (
    <div style={{ marginTop: 28 }}>
      <Styles />

      {/* ── 总览band ── */}
      <div className="grid gap-[14px] mb-5" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))" }}>
        <Metric label="总记录数" value={String(d.totalRecords)} />
        <Metric label="去重标的" value={String(d.uniqueTargets)} />
        <Metric label="🔄 已重返" value={String(d.reenteredCount)} accent />
        <Metric label="🔍 二次启动" value={String(d.secondStartCount)} />
      </div>

      {/* 强/中/弱分布 + 来源分布 */}
      <div className="grid gap-[18px] mb-5" style={{ gridTemplateColumns: "1.1fr 1fr" }}>
        <section className="ge-card" style={{ padding: 20 }}>
          <H>强 / 中 / 弱 信号分布</H>
          <div className="flex gap-3 mb-4">
            <Chip label="强" count={dist.strong} fg="#1f7a4d" bg="rgba(31,122,77,.1)" />
            <Chip label="中" count={dist.mid} fg="#9a6a12" bg="rgba(196,154,58,.14)" />
            <Chip label="弱" count={dist.weak} fg="#5f6c82" bg="var(--border-soft)" />
          </div>
          <div style={{ display: "flex", height: 16, borderRadius: 8, overflow: "hidden", border: "1px solid var(--border)" }}>
            <Seg w={(dist.strong / distTotal) * 100} color="#1f7a4d" title={`强 ${dist.strong}`} />
            <Seg w={(dist.mid / distTotal) * 100} color="#c79a3a" title={`中 ${dist.mid}`} />
            <Seg w={(dist.weak / distTotal) * 100} color="#aeb8c8" title={`弱 ${dist.weak}`} />
          </div>
        </section>

        <section className="ge-card" style={{ padding: 20 }}>
          <H>信号来源分布</H>
          {sources.length === 0 ? (
            <p style={{ color: "var(--muted)", fontSize: 13 }}>暂无来源。</p>
          ) : (
            <div className="flex flex-col gap-2">
              {sources.map(([name, n]) => (
                <div key={name}>
                  <div className="flex justify-between mb-1" style={{ fontSize: 11.5, color: "var(--muted)" }}>
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "78%" }} title={name}>{name}</span>
                    <span className="num">{n}</span>
                  </div>
                  <div style={{ height: 7, borderRadius: 4, background: "#f0f3f8", overflow: "hidden" }}>
                    <div style={{ height: "100%", width: `${Math.max(3, (n / maxSource) * 100)}%`, background: ACCENT, borderRadius: 4 }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* ── 控制行 ── */}
      <section className="ge-card mb-6" style={{ padding: 20 }}>
        <H>数据 / 阈值</H>
        <div className="grid gap-[16px]" style={{ gridTemplateColumns: "1.3fr 1fr" }}>
          <div>
            <label className="block mb-1.5" style={{ fontSize: 11.5, color: "var(--muted)" }}>粘贴信号记录 JSON（数组）</label>
            <textarea
              className="ge-textarea thin-scroll"
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
              placeholder='[{"code":"600000.SH","name":"…","up":6.2,"dc":4.1,"source":"UP_TOP3","firstDate":20260629,"lastDate":20260629}]'
            />
            <div className="flex gap-2.5 mt-2.5 flex-wrap">
              <button type="button" className="ge-btn ge-btn-accent" onClick={applyJSON}>应用</button>
              <button type="button" className="ge-btn ge-btn-ghost" onClick={useSample}>用样例数据</button>
            </div>
            {parseError && <p style={{ color: "var(--negative)", fontSize: 12.5, marginTop: 10, fontWeight: 500 }}>{parseError}</p>}
          </div>
          <div>
            <label className="block mb-1.5" style={{ fontSize: 11.5, color: "var(--muted)" }}>分级阈值（实时重算）</label>
            <div className="grid gap-[9px]" style={{ gridTemplateColumns: "1fr 1fr 1fr" }}>
              <CfgField label="强 UP" value={cfgVal("strongUP")} onChange={(v) => setCfg("strongUP", v)} />
              <CfgField label="强 DC" value={cfgVal("strongDC")} onChange={(v) => setCfg("strongDC", v)} />
              <CfgField label="中 UP" value={cfgVal("midUP")} onChange={(v) => setCfg("midUP", v)} />
              <CfgField label="中 DC" value={cfgVal("midDC")} onChange={(v) => setCfg("midDC", v)} />
              <CfgField label="staleCount" value={cfgVal("staleCount")} onChange={(v) => setCfg("staleCount", v)} step="1" />
              <CfgField label="staleDays" value={cfgVal("staleDays")} onChange={(v) => setCfg("staleDays", v)} step="1" />
            </div>
            <p style={{ fontSize: 11, color: "var(--soft)", marginTop: 10, lineHeight: 1.55 }}>
              数据截至 {fmtDate(d.asOf)} · 同一批记录与配置永远得到同一份台账。
            </p>
          </div>
        </div>
      </section>

      {/* ── tabs ── */}
      <div className="ge-tabs">
        <Tab id="strong" tab={tab} setTab={setTab}>强信号专区 ({ledger.strongZone.length})</Tab>
        <Tab id="reentry" tab={tab} setTab={setTab}>重返监控 ({ledger.reentryMonitor.length})</Tab>
        <Tab id="blind" tab={tab} setTab={setTab}>盲区挖掘 ({ledger.blindSpots.length})</Tab>
        <Tab id="all" tab={tab} setTab={setTab}>全部记录 ({ledger.targets.length})</Tab>
        <Tab id="daily" tab={tab} setTab={setTab}>每日变化日志</Tab>
      </div>

      {tab === "strong" && <StrongZone rows={ledger.strongZone} />}
      {tab === "reentry" && <ReentryMonitor rows={ledger.reentryMonitor} reentryPct={cfgVal("reentryDeviationPct")} />}
      {tab === "blind" && <BlindSpots rows={ledger.blindSpots} />}
      {tab === "all" && <AllTargets rows={ledger.targets} />}
      {tab === "daily" && <DailyLog ledger={ledger} />}
    </div>
  );
}

/* ════════════════════════ tab 内容 ════════════════════════ */
function StrongZone({ rows }: { rows: Target[] }) {
  return (
    <Scroll>
      <table className="ge-table">
        <thead>
          <tr>
            <Th>代码</Th><Th>名称</Th><Th>行业</Th><Th>区间</Th><Th right>次数</Th><Th right>UP</Th><Th right>DC</Th><Th right>累计涨幅</Th><Th>盲区</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.code} className="ge-row">
              <Td mono>{t.code}</Td>
              <Td bold>{t.name}</Td>
              <Td muted>{t.industry}</Td>
              <Td muted small>{fmtDate(t.firstDate)} → {fmtDate(t.lastDate)}</Td>
              <Td mono right>{t.signalCount}</Td>
              <Td mono right>{num(t.up)}</Td>
              <Td mono right>{num(t.dc)}</Td>
              <Td mono right>
                <span style={{ color: t.cumReturn == null ? undefined : t.cumReturn >= 0 ? "var(--positive)" : "var(--negative)" }}>{pct(t.cumReturn)}</span>
              </Td>
              <Td>{t.blindSpot ? <span style={{ color: ACCENT }}>{t.blindFlag}</span> : <span style={{ color: "var(--soft)" }}>—</span>}</Td>
            </tr>
          ))}
          <Empty cols={9} n={rows.length} />
        </tbody>
      </table>
    </Scroll>
  );
}

function ReentryMonitor({ rows, reentryPct }: { rows: Target[]; reentryPct: number }) {
  return (
    <Scroll>
      <table className="ge-table">
        <thead>
          <tr><Th>代码</Th><Th>名称</Th><Th right>首次 MA20 偏离度</Th><Th>重返信号</Th></tr>
        </thead>
        <tbody>
          {rows.map((t) => {
            const near = t.deviation != null && Math.abs(t.deviation) <= reentryPct;
            return (
              <tr key={t.code} className="ge-row">
                <Td mono>{t.code}</Td>
                <Td bold>{t.name}</Td>
                <Td mono right>
                  <span style={near ? { color: ACCENT, fontWeight: 700, background: "rgba(176,58,91,.1)", borderRadius: 5, padding: "1px 6px" } : undefined}>
                    {pct(t.deviation)}
                  </span>
                </Td>
                <Td>{t.reentrySignal}</Td>
              </tr>
            );
          })}
          <Empty cols={4} n={rows.length} />
        </tbody>
      </table>
    </Scroll>
  );
}

function BlindSpots({ rows }: { rows: Target[] }) {
  return (
    <Scroll>
      <table className="ge-table">
        <thead>
          <tr><Th>代码</Th><Th>名称</Th><Th right>UP</Th><Th right>DC</Th><Th>来源</Th><Th>首次日期</Th></tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.code} className="ge-row">
              <Td mono>{t.code}</Td>
              <Td bold>{t.name}</Td>
              <Td mono right>{num(t.up)}</Td>
              <Td mono right>{num(t.dc)}</Td>
              <Td muted small>{t.source || "—"}</Td>
              <Td mono>{fmtDate(t.firstDate)}</Td>
            </tr>
          ))}
          <Empty cols={6} n={rows.length} />
        </tbody>
      </table>
    </Scroll>
  );
}

function AllTargets({ rows }: { rows: Target[] }) {
  return (
    <Scroll>
      <table className="ge-table">
        <thead>
          <tr>
            <Th>代码</Th><Th>名称</Th><Th>行业</Th><Th>首次</Th><Th>最近</Th><Th right>次数</Th><Th right>UP</Th><Th right>DC</Th><Th>等级</Th><Th>来源</Th><Th right>累计涨幅</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => {
            const lc = levelColor(t.level);
            return (
              <tr key={t.code} className="ge-row">
                <Td mono>{t.code}</Td>
                <Td bold>{t.name}</Td>
                <Td muted>{t.industry}</Td>
                <Td mono small>{fmtDate(t.firstDate)}</Td>
                <Td mono small>{fmtDate(t.lastDate)}</Td>
                <Td mono right>{t.signalCount}</Td>
                <Td mono right>{num(t.up)}</Td>
                <Td mono right>{num(t.dc)}</Td>
                <Td>
                  <span style={{ color: lc.fg, background: lc.bg, borderRadius: 6, padding: "2px 7px", fontSize: 11, fontWeight: 600, whiteSpace: "nowrap" }}>{t.level}</span>
                </Td>
                <Td muted small>{t.source || "—"}</Td>
                <Td mono right>
                  <span style={{ color: t.cumReturn == null ? undefined : t.cumReturn >= 0 ? "var(--positive)" : "var(--negative)" }}>{pct(t.cumReturn)}</span>
                </Td>
              </tr>
            );
          })}
          <Empty cols={11} n={rows.length} />
        </tbody>
      </table>
    </Scroll>
  );
}

function DailyLog({ ledger }: { ledger: ReturnType<typeof computeLedger> }) {
  const log = ledger.dailyLog;
  return (
    <div className="ge-card" style={{ padding: 22 }}>
      <div className="flex items-baseline justify-between mb-4 flex-wrap" style={{ gap: 10 }}>
        <H>每日变化日志</H>
        <span className="num" style={{ fontSize: 12.5, color: "var(--muted)" }}>数据截至 {fmtDate(log.date)}</span>
      </div>
      <div className="grid gap-[14px]" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))" }}>
        <Metric label="今日新增" value={String(log.newToday)} accent />
        <Metric label="今日重返" value={String(log.reenteredToday)} />
        <Metric label="今日二次启动" value={String(log.secondToday)} />
      </div>
    </div>
  );
}

/* ════════════════════════ 小组件 ════════════════════════ */
function H({ children }: { children: React.ReactNode }) {
  return <div className="ge-section-title">{children}</div>;
}

function Metric({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="ge-card" style={{ padding: 16 }}>
      <small className="block mb-1.5" style={{ fontSize: 10.5, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--muted)" }}>{label}</small>
      <b className="num" style={{ fontSize: 22, fontWeight: 600, color: accent ? ACCENT : undefined }}>{value}</b>
    </div>
  );
}

function Chip({ label, count, fg, bg }: { label: string; count: number; fg: string; bg: string }) {
  return (
    <div style={{ flex: 1, borderRadius: 10, background: bg, padding: "10px 12px", textAlign: "center" }}>
      <div style={{ fontSize: 11.5, color: fg, fontWeight: 600, marginBottom: 3 }}>{label}信号</div>
      <b className="num" style={{ fontSize: 22, fontWeight: 700, color: fg }}>{count}</b>
    </div>
  );
}

function Seg({ w, color, title }: { w: number; color: string; title: string }) {
  if (w <= 0) return null;
  return <div title={title} style={{ width: `${w}%`, background: color }} />;
}

function CfgField({ label, value, onChange, step = "any" }: { label: string; value: number; onChange: (v: string) => void; step?: string }) {
  return (
    <label className="flex flex-col" style={{ gap: 4 }}>
      <span style={{ fontSize: 10, color: "var(--muted)", whiteSpace: "nowrap" }}>{label}</span>
      <input type="number" step={step} className="num ge-cfg" value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

function Tab({ id, tab, setTab, children }: { id: TabKey; tab: TabKey; setTab: (t: TabKey) => void; children: React.ReactNode }) {
  const active = tab === id;
  return (
    <button type="button" onClick={() => setTab(id)} className="ge-tab" style={active ? { color: ACCENT, borderBottomColor: ACCENT } : undefined}>
      {children}
    </button>
  );
}

function Scroll({ children }: { children: React.ReactNode }) {
  return <div className="ge-card thin-scroll" style={{ maxHeight: 440, overflow: "auto" }}>{children}</div>;
}

function Th({ children, right }: { children?: React.ReactNode; right?: boolean }) {
  return <th className="ge-sticky" style={{ textAlign: right ? "right" : "left" }}>{children}</th>;
}
function Td({ children, right, bold, muted, mono, small }: { children: React.ReactNode; right?: boolean; bold?: boolean; muted?: boolean; mono?: boolean; small?: boolean }) {
  return (
    <td className={mono ? "num" : undefined} style={{
      textAlign: right ? "right" : "left",
      fontWeight: bold ? 600 : undefined,
      color: muted ? "var(--muted)" : undefined,
      fontSize: small ? 11.5 : undefined,
    }}>{children}</td>
  );
}
function Empty({ cols, n }: { cols: number; n: number }) {
  if (n > 0) return null;
  return <tr><td colSpan={cols} style={{ padding: "18px 12px", color: "var(--muted)", fontSize: 13, textAlign: "center" }}>暂无记录。</td></tr>;
}

/* ════════════════════════ 作用域样式 ════════════════════════ */
function Styles() {
  return (
    <style>{`
      .ge-card { background: var(--surface); border: 1px solid var(--border); border-radius: 16px;
        box-shadow: 0 1px 2px rgba(15,27,48,.04), 0 18px 36px -28px rgba(15,27,48,.2); }
      .ge-section-title { font-size: 12px; letter-spacing: .12em; text-transform: uppercase; color: ${ACCENT}; font-weight: 600; margin-bottom: 14px; }

      .ge-textarea { width: 100%; min-height: 92px; resize: vertical; padding: 10px 12px; border-radius: 10px;
        font-size: 12px; font-family: var(--font-mono, ui-monospace, monospace); line-height: 1.5;
        border: 1px solid var(--border); background: #fbfcfe; color: var(--ink); outline: none; }
      .ge-textarea:focus { border-color: ${ACCENT}; box-shadow: 0 0 0 3px rgba(176,58,91,.12); }

      .ge-cfg { width: 100%; padding: 6px 8px; border-radius: 8px; font-size: 12.5px;
        border: 1px solid var(--border); background: #fbfcfe; color: var(--ink); outline: none; }
      .ge-cfg:focus { border-color: ${ACCENT}; box-shadow: 0 0 0 3px rgba(176,58,91,.12); }

      .ge-btn { display: inline-flex; align-items: center; padding: 8px 18px; border-radius: 10px;
        font-weight: 600; font-size: 13px; cursor: pointer; border: 1px solid transparent; }
      .ge-btn-accent { color: #fff; border: 0; background: ${ACCENT};
        box-shadow: 0 8px 18px -10px rgba(176,58,91,.7); }
      .ge-btn-accent:hover { filter: brightness(1.05); }
      .ge-btn-ghost { background: var(--surface); color: var(--ink); border: 1px solid var(--border); }
      .ge-btn-ghost:hover { background: var(--border-soft); }

      .ge-tabs { display: flex; flex-wrap: wrap; gap: 4px; border-bottom: 1px solid var(--border); margin-bottom: 16px; }
      .ge-tab { padding: 9px 14px; font-size: 13px; font-weight: 600; color: var(--muted);
        background: none; border: 0; border-bottom: 2px solid transparent; cursor: pointer; margin-bottom: -1px; }
      .ge-tab:hover { color: var(--ink); }

      .ge-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
      .ge-table th { font-weight: 500; color: var(--soft); font-size: 11px; padding: 8px 11px;
        border-bottom: 1px solid var(--border); white-space: nowrap; letter-spacing: .02em; }
      .ge-table td { padding: 7px 11px; border-bottom: 1px solid var(--border-soft); white-space: nowrap; }
      .ge-row { transition: background .12s; }
      .ge-row:hover { background: var(--border-soft); }
      .ge-sticky { position: sticky; top: 0; background: var(--surface); z-index: 1; }
    `}</style>
  );
}
