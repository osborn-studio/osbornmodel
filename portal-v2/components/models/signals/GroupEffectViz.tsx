"use client";

// 右侧输出半区：从 components/GroupEffectLedger.tsx 逐字迁移的总览（指标带 + 强/中/弱分布 + 来源分布）
// + tab 栏 + tab 内容（StrongZone/ReentryMonitor/BlindSpots/AllTargets/DailyLog）。
// 原主体渲染顺序是 总览 → 数据/阈值卡片(Form) → tabs，因此本文件拆成 GroupEffectOverview +
// GroupEffectTabs 两个编排导出，供瘦编排器在两者之间插入 <GroupEffectForm/>，渲染结果与原文件逐字相同。

import { computeLedger, type Target } from "@/lib/signals/groupEffectLedger";
import { ACCENT, pct, fmtDate, num, levelColor } from "@/lib/models/signals/format";

export type TabKey = "strong" | "reentry" | "blind" | "all" | "daily";

/* ════════════════════════ 编排组件（总览：指标带 + 强/中/弱分布 + 来源分布） ════════════════════════ */
// 对应原主体渲染顺序中「数据/阈值」卡片之前的部分；拆出以便编排器能在总览与 tabs 之间插入 GroupEffectForm。
export function GroupEffectOverview({ ledger }: { ledger: ReturnType<typeof computeLedger> }) {
  const d = ledger.dashboard;

  // 来源分布（按数量降序，取前 8）。
  const sources = Object.entries(d.sourceDist)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);
  const maxSource = Math.max(...sources.map(([, n]) => n), 1);

  const dist = d.strengthDist;
  const distTotal = Math.max(dist.strong + dist.mid + dist.weak, 1);

  return (
    <>
      {/* ── 总览band ── */}
      <div className="grid gap-[14px] mb-5" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))" }}>
        <Metric label="总记录数" value={String(d.totalRecords)} />
        <Metric label="去重标的" value={String(d.uniqueTargets)} />
        <Metric label="🔄 已重返" value={String(d.reenteredCount)} accent />
        <Metric label="🔍 二次启动" value={String(d.secondStartCount)} />
      </div>

      {/* 强/中/弱分布 + 来源分布 */}
      <div className="grid grid-cols-1 gap-[18px] mb-5 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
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
    </>
  );
}

/* ════════════════════════ 编排组件（tab 栏 + 当前 tab 内容） ════════════════════════ */
// 对应原主体渲染顺序中「数据/阈值」卡片之后的部分。
export function GroupEffectTabs({
  ledger, tab, setTab, reentryPct,
}: {
  ledger: ReturnType<typeof computeLedger>;
  tab: TabKey;
  setTab: (t: TabKey) => void;
  reentryPct: number;
}) {
  return (
    <>
      {/* ── tabs ── */}
      <div className="ge-tabs">
        <Tab id="strong" tab={tab} setTab={setTab}>强信号专区 ({ledger.strongZone.length})</Tab>
        <Tab id="reentry" tab={tab} setTab={setTab}>重返监控 ({ledger.reentryMonitor.length})</Tab>
        <Tab id="blind" tab={tab} setTab={setTab}>盲区挖掘 ({ledger.blindSpots.length})</Tab>
        <Tab id="all" tab={tab} setTab={setTab}>全部记录 ({ledger.targets.length})</Tab>
        <Tab id="daily" tab={tab} setTab={setTab}>每日变化日志</Tab>
      </div>

      {tab === "strong" && <StrongZone rows={ledger.strongZone} />}
      {tab === "reentry" && <ReentryMonitor rows={ledger.reentryMonitor} reentryPct={reentryPct} />}
      {tab === "blind" && <BlindSpots rows={ledger.blindSpots} />}
      {tab === "all" && <AllTargets rows={ledger.targets} />}
      {tab === "daily" && <DailyLog ledger={ledger} />}
    </>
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
