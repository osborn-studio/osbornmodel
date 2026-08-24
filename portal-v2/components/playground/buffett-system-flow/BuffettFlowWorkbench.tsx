"use client";
/**
 * WP-2F：investment.buffett-system-flow 客户端工作台。
 *
 * 边界（WP-2D 契约的浏览器侧执行）：
 *   * 只调用三条已验收 HTTP API；状态刷新一律采用服务端返回的精确 state。
 *   * 只使用公共 action 字符串 + 扁平字段（contract.ts 构造器过滤注入键）。
 *   * 幂等键/子运行 ID 每次点击由 crypto.randomUUID 派生；expectedRevision
 *     恒取自最近一次服务端响应；409 冲突只提供显式安全 GET 刷新，不重放动作。
 *   * 绝不自动通过 gate/breaker：所有 PASS/RECORD 均为显式用户操作。
 *   * 证据/说明文本只作惰性展示与透传，永不参与控制流。
 */
import { useCallback, useMemo, useState } from "react";
import { PlaygroundShell } from "@/components/playground/PlaygroundShell";
import { EvidenceTable } from "@/components/playground/EvidenceTable";
import type { EvidenceRecord, VersionTuple } from "@/lib/playground/types";
import {
  BREAKER_UI_LABELS,
  BREAKER_UI_ORDER,
  BUFFETT_UI_PUBLIC_ACTIONS,
  buildCreateRunPayload,
  buildTransitionPayload,
  childHandoffHref,
  isRevisionConflict,
  newChildRunId,
  newIdempotencyKey,
  nextBreakerToRecord,
  type BreakerUiId,
  type BuffettErrorView,
  type BuffettRunView,
  type ChildRunModeUi,
  type ChildRunStatusUi,
  type DownstreamSkillLink,
  type AuditCheckDraft,
} from "./contract";
import {
  EMPTY_AUDIT_CHECK_DRAFT,
  buildAuditChecks,
} from "./contract";
import { createBuffettRun, fetchBuffettRun, transitionBuffettRun } from "./api";

// ─── 展示常量 ─────────────────────────────────────────────────────────────────

const PHASES = ["P0", "P1", "P2", "P3", "P4", "P5"] as const;
const PHASE_TITLES: Record<(typeof PHASES)[number], string> = {
  P0: "主体与证据",
  P1: "身份确认",
  P2: "技能与子运行",
  P3: "深度检查",
  P4: "熔断与局限",
  P5: "报告",
};
const REPORT_STATUS_TEXT: Record<BuffettRunView["reportStatus"], string> = {
  pending: "待定",
  blocked: "已阻断",
  conditional: "有条件",
  ready: "就绪",
};
const CARD = "rounded-2xl bg-white p-5";
const CARD_BORDER = { border: "1px solid var(--border)" } as const;
const LABEL_CLASS = "mb-1 block text-[11px] font-semibold";
const INPUT_CLASS =
  "w-full rounded-lg px-3 py-2 text-[12px] bg-white text-[var(--ink)] outline-none";
const INPUT_STYLE = { border: "1px solid var(--border)" } as const;
const BUTTON_CLASS =
  "rounded-lg px-4 py-2 text-[12px] font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed";
const BUTTON_PRIMARY = { background: "var(--ink)", color: "var(--paper)" } as const;
const BUTTON_GHOST = { border: "1px solid var(--border)" } as const;

function Section({ title, children, actions }: {
  title: string;
  children: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <section className={CARD} style={CARD_BORDER} aria-label={title}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="font-display text-base font-semibold">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

function StatusPill({ tone, children }: { tone: "pass" | "fail" | "muted"; children: React.ReactNode }) {
  return (
    <span
      className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
      style={{
        border: "1px solid var(--border)",
        color: tone === "pass" ? "var(--positive)" : tone === "fail" ? "var(--negative)" : "var(--muted)",
      }}
    >
      {children}
    </span>
  );
}

// ─── 错误/状态区域 ────────────────────────────────────────────────────────────

function ErrorRegion({
  error,
  onSafeRefresh,
}: {
  error: BuffettErrorView;
  onSafeRefresh: (() => void) | null;
}) {
  return (
    <div
      role="alert"
      aria-live="assertive"
      className="rounded-2xl p-4 text-[12px]"
      style={{ border: "1px solid var(--negative)", color: "var(--negative)" }}
    >
      <p className="font-semibold">
        请求失败（HTTP {error.status} · {error.code}）
        {error.retriable ? " · 可重试" : " · 不可自动重试"}
      </p>
      <p className="mt-1">{error.message}</p>
      {error.correlationId ? (
        <p className="num mt-1 text-[11px]">
          关联 ID：<span data-testid="correlation-id">{error.correlationId}</span>
        </p>
      ) : null}
      {isRevisionConflict(error) && onSafeRefresh ? (
        <div className="mt-2">
          <p>状态已被其它会话更新（修订版本冲突）。请先安全刷新本地状态，再重新确认操作。</p>
          <button type="button" onClick={onSafeRefresh} className={`${BUTTON_CLASS} mt-2`} style={BUTTON_GHOST}>
            安全刷新状态（GET，不重放动作）
          </button>
        </div>
      ) : null}
    </div>
  );
}

// ─── 创建表单（可编辑示例值；非隐藏控制数据） ────────────────────────────────

interface EvidenceDraft {
  id: string;
  claim: string;
  value: string;
  unit: string;
  period: string;
  entityScope: string;
  epistemicStatus: EvidenceRecord["epistemicStatus"];
  sourceId: string;
  confidence: EvidenceRecord["confidence"];
}

interface CreateDraft {
  entityId: string;
  entityName: string;
  valuationDate: string;
  currency: string;
  unit: string;
  researchObjective: string;
  researchScope: string;
  knownLimitationsText: string;
  evidence: EvidenceDraft[];
}

/** 确定性示例初值：仅作为用户可编辑的例子，不参与任何隐藏控制流。 */
const STARTER_DRAFT: CreateDraft = {
  entityId: "EXAMPLE-0001",
  entityName: "示例公司（可编辑）",
  valuationDate: "2026-06-30",
  currency: "USD",
  unit: "million",
  researchObjective: "示例：评估目标公司在能力圈内的长期盈利能力与安全边际。",
  researchScope: "示例：公开年报与最近四个季度财报；不含管理层访谈。",
  knownLimitationsText: "示例：未包含 2026Q2 之后的新披露",
  evidence: [
    {
      id: "ev-example-1",
      claim: "示例：近四年营收复合增速",
      value: "12.5",
      unit: "%",
      period: "FY2022-FY2025",
      entityScope: "consolidated",
      epistemicStatus: "fact",
      sourceId: "example-annual-report",
      confidence: "medium",
    },
  ],
};

function draftToEvidence(draft: CreateDraft): EvidenceRecord[] {
  return draft.evidence
    .filter((row) => row.claim.trim() !== "" && row.sourceId.trim() !== "")
    .map((row, index) => ({
      id: row.id.trim() || `ev-${index + 1}`,
      claim: row.claim,
      value: row.value.trim() === "" ? undefined : /^-?\d+(\.\d+)?$/.test(row.value.trim()) ? Number(row.value) : row.value,
      unit: row.unit.trim() === "" ? undefined : row.unit,
      period: row.period.trim() === "" ? undefined : row.period,
      entityScope: row.entityScope,
      epistemicStatus: row.epistemicStatus,
      sourceId: row.sourceId,
      confidence: row.confidence,
    }));
}

function CreateForm({
  draft,
  setDraft,
  pending,
  onSubmit,
}: {
  draft: CreateDraft;
  setDraft: (next: CreateDraft) => void;
  pending: boolean;
  onSubmit: () => void;
}) {
  const setField = (key: keyof CreateDraft, value: string) => setDraft({ ...draft, [key]: value });
  const setEvidenceRow = (index: number, patch: Partial<EvidenceDraft>) => {
    const evidence = draft.evidence.map((row, i) => (i === index ? { ...row, ...patch } : row));
    setDraft({ ...draft, evidence });
  };
  return (
    <form
      aria-label="创建 Buffett 工作流运行"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
      className="space-y-5"
    >
      <Section title="主体身份（subject）">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className={LABEL_CLASS} htmlFor="subject-entity-id">entityId</label>
            <input id="subject-entity-id" className={INPUT_CLASS} style={INPUT_STYLE} value={draft.entityId} onChange={(e) => setField("entityId", e.target.value)} required />
          </div>
          <div>
            <label className={LABEL_CLASS} htmlFor="subject-entity-name">entityName</label>
            <input id="subject-entity-name" className={INPUT_CLASS} style={INPUT_STYLE} value={draft.entityName} onChange={(e) => setField("entityName", e.target.value)} required />
          </div>
          <div>
            <label className={LABEL_CLASS} htmlFor="subject-valuation-date">valuationDate（YYYY-MM-DD）</label>
            <input id="subject-valuation-date" className={INPUT_CLASS} style={INPUT_STYLE} value={draft.valuationDate} onChange={(e) => setField("valuationDate", e.target.value)} required placeholder="YYYY-MM-DD" />
          </div>
          <div>
            <label className={LABEL_CLASS} htmlFor="subject-currency">currency（大写三字母）</label>
            <input id="subject-currency" className={INPUT_CLASS} style={INPUT_STYLE} value={draft.currency} onChange={(e) => setField("currency", e.target.value)} required placeholder="USD" />
          </div>
          <div>
            <label className={LABEL_CLASS} htmlFor="subject-unit">unit（可选）</label>
            <input id="subject-unit" className={INPUT_CLASS} style={INPUT_STYLE} value={draft.unit} onChange={(e) => setField("unit", e.target.value)} />
          </div>
        </div>
      </Section>

      <Section title="研究目标 / 范围 / 已知局限（惰性文本，仅作数据）">
        <div className="space-y-3">
          <div>
            <label className={LABEL_CLASS} htmlFor="research-objective">researchObjective</label>
            <textarea id="research-objective" rows={2} className={INPUT_CLASS} style={INPUT_STYLE} value={draft.researchObjective} onChange={(e) => setField("researchObjective", e.target.value)} />
          </div>
          <div>
            <label className={LABEL_CLASS} htmlFor="research-scope">researchScope</label>
            <textarea id="research-scope" rows={2} className={INPUT_CLASS} style={INPUT_STYLE} value={draft.researchScope} onChange={(e) => setField("researchScope", e.target.value)} />
          </div>
          <div>
            <label className={LABEL_CLASS} htmlFor="known-limitations">knownLimitations（每行一条）</label>
            <textarea id="known-limitations" rows={2} className={INPUT_CLASS} style={INPUT_STYLE} value={draft.knownLimitationsText} onChange={(e) => setField("knownLimitationsText", e.target.value)} />
          </div>
        </div>
      </Section>

      <Section
        title="证据记录（EvidenceRecord）"
        actions={
          <button
            type="button"
            className={BUTTON_CLASS}
            style={BUTTON_GHOST}
            onClick={() =>
              setDraft({
                ...draft,
                evidence: [
                  ...draft.evidence,
                  {
                    id: `ev-${draft.evidence.length + 1}`,
                    claim: "",
                    value: "",
                    unit: "",
                    period: "",
                    entityScope: "consolidated",
                    epistemicStatus: "assumption",
                    sourceId: "",
                    confidence: "low",
                  },
                ],
              })
            }
          >
            添加证据行
          </button>
        }
      >
        <div className="space-y-4">
          {draft.evidence.map((row, index) => (
            <fieldset key={index} className="rounded-xl p-3" style={{ border: "1px solid var(--border-soft)" }}>
              <legend className="px-1 text-[11px]" style={{ color: "var(--soft)" }}>证据 {index + 1}</legend>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div><label className={LABEL_CLASS} htmlFor={`ev-${index}-id`}>id</label>
                  <input id={`ev-${index}-id`} className={INPUT_CLASS} style={INPUT_STYLE} value={row.id} onChange={(e) => setEvidenceRow(index, { id: e.target.value })} /></div>
                <div className="lg:col-span-2"><label className={LABEL_CLASS} htmlFor={`ev-${index}-claim`}>claim</label>
                  <input id={`ev-${index}-claim`} className={INPUT_CLASS} style={INPUT_STYLE} value={row.claim} onChange={(e) => setEvidenceRow(index, { claim: e.target.value })} /></div>
                <div><label className={LABEL_CLASS} htmlFor={`ev-${index}-value`}>value</label>
                  <input id={`ev-${index}-value`} className={INPUT_CLASS} style={INPUT_STYLE} value={row.value} onChange={(e) => setEvidenceRow(index, { value: e.target.value })} /></div>
                <div><label className={LABEL_CLASS} htmlFor={`ev-${index}-unit`}>unit</label>
                  <input id={`ev-${index}-unit`} className={INPUT_CLASS} style={INPUT_STYLE} value={row.unit} onChange={(e) => setEvidenceRow(index, { unit: e.target.value })} /></div>
                <div><label className={LABEL_CLASS} htmlFor={`ev-${index}-period`}>period</label>
                  <input id={`ev-${index}-period`} className={INPUT_CLASS} style={INPUT_STYLE} value={row.period} onChange={(e) => setEvidenceRow(index, { period: e.target.value })} /></div>
                <div><label className={LABEL_CLASS} htmlFor={`ev-${index}-scope`}>entityScope</label>
                  <input id={`ev-${index}-scope`} className={INPUT_CLASS} style={INPUT_STYLE} value={row.entityScope} onChange={(e) => setEvidenceRow(index, { entityScope: e.target.value })} /></div>
                <div><label className={LABEL_CLASS} htmlFor={`ev-${index}-epistemic`}>epistemicStatus</label>
                  <select id={`ev-${index}-epistemic`} className={INPUT_CLASS} style={INPUT_STYLE} value={row.epistemicStatus} onChange={(e) => setEvidenceRow(index, { epistemicStatus: e.target.value as EvidenceRecord["epistemicStatus"] })}>
                    <option value="fact">fact</option><option value="assumption">assumption</option><option value="inference">inference</option>
                  </select></div>
                <div><label className={LABEL_CLASS} htmlFor={`ev-${index}-source`}>sourceId</label>
                  <input id={`ev-${index}-source`} className={INPUT_CLASS} style={INPUT_STYLE} value={row.sourceId} onChange={(e) => setEvidenceRow(index, { sourceId: e.target.value })} /></div>
                <div><label className={LABEL_CLASS} htmlFor={`ev-${index}-confidence`}>confidence</label>
                  <select id={`ev-${index}-confidence`} className={INPUT_CLASS} style={INPUT_STYLE} value={row.confidence} onChange={(e) => setEvidenceRow(index, { confidence: e.target.value as EvidenceRecord["confidence"] })}>
                    <option value="high">high</option><option value="medium">medium</option><option value="low">low</option>
                  </select></div>
              </div>
              {draft.evidence.length > 1 ? (
                <button
                  type="button"
                  className={`${BUTTON_CLASS} mt-3`}
                  style={BUTTON_GHOST}
                  onClick={() => setDraft({ ...draft, evidence: draft.evidence.filter((_, i) => i !== index) })}
                >
                  删除本行
                </button>
              ) : null}
            </fieldset>
          ))}
        </div>
      </Section>

      <div className="flex items-center gap-3">
        <button type="submit" className={BUTTON_CLASS} style={BUTTON_PRIMARY} disabled={pending}>
          {pending ? "创建中…" : "创建运行（POST /runs）"}
        </button>
        <p className="text-[11px]" style={{ color: "var(--soft)" }}>
          示例值仅为可编辑初值；runId 由服务端生成，客户端不提交任何身份字段。
        </p>
      </div>
    </form>
  );
}

// ─── 主组件 ───────────────────────────────────────────────────────────────────

export interface BuffettFlowWorkbenchProps {
  version: VersionTuple;
  /** 服务端经 playground registry 派生的合法下游映射（窄呈现映射）。 */
  downstream: readonly DownstreamSkillLink[];
}

export function BuffettFlowWorkbench({ version, downstream }: BuffettFlowWorkbenchProps) {
  const [draft, setDraft] = useState<CreateDraft>(STARTER_DRAFT);
  const [state, setState] = useState<BuffettRunView | null>(null);
  const [error, setError] = useState<BuffettErrorView | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  // 转移表单局部状态
  const [selectedSkills, setSelectedSkills] = useState<string[]>([]);
  const [childSkillId, setChildSkillId] = useState(downstream[0]?.skillId ?? "");
  const [childMode, setChildMode] = useState<ChildRunModeUi>("draft");
  const [attachChildId, setAttachChildId] = useState("");
  const [attachStatus, setAttachStatus] = useState<ChildRunStatusUi>("succeeded");
  const [attachTerminalShare, setAttachTerminalShare] = useState("0.8");
  const [attachChecks, setAttachChecks] = useState<AuditCheckDraft[]>([]);
  const [breakerStatus, setBreakerStatus] = useState<"pass" | "fail">("pass");
  const [breakerNote, setBreakerNote] = useState("");
  const [limitationText, setLimitationText] = useState("");
  const [overrideReason, setOverrideReason] = useState("");
  const [overrideTimestamp, setOverrideTimestamp] = useState("");
  const [overrideRisksText, setOverrideRisksText] = useState("");

  const runStatus: "idle" | "running" | "succeeded" | "blocked" | "failed" = useMemo(() => {
    if (!state) return "idle";
    if (pending) return "running";
    if (state.reportStatus === "ready") return "succeeded";
    if (state.reportStatus === "blocked" || state.blockers.length > 0) return "blocked";
    return "idle";
  }, [state, pending]);

  /** ATTACH checks 行编辑：零行 → 合法空数组；任一行非法 → 实时错误并阻止提交。 */
  const attachChecksParse = useMemo(
    () =>
      attachChecks.length === 0
        ? ({ ok: true, checks: [] } as const)
        : buildAuditChecks(attachChecks),
    [attachChecks],
  );

  const safeRefresh = useCallback(async () => {
    if (!state) return;
    setPending("refresh");
    setError(null);
    try {
      const fresh = await fetchBuffettRun(state.runId);
      setState(fresh);
    } catch (e) {
      setError(e as BuffettErrorView);
    } finally {
      setPending(null);
    }
  }, [state]);

  const submitCreate = useCallback(async () => {
    setPending("create");
    setError(null);
    try {
      const payload = buildCreateRunPayload({
        idempotencyKey: newIdempotencyKey(),
        subject: {
          entityId: draft.entityId,
          entityName: draft.entityName,
          valuationDate: draft.valuationDate,
          currency: draft.currency,
          ...(draft.unit.trim() === "" ? {} : { unit: draft.unit }),
        },
        evidence: draftToEvidence(draft),
        researchObjective: draft.researchObjective,
        researchScope: draft.researchScope,
        knownLimitations: draft.knownLimitationsText
          .split("\n")
          .map((line) => line.trim())
          .filter((line) => line !== ""),
      });
      const result = await createBuffettRun(payload);
      setState(result.state);
    } catch (e) {
      setError(e as BuffettErrorView);
    } finally {
      setPending(null);
    }
  }, [draft]);

  const runTransition = useCallback(
    async (
      action: (typeof BUFFETT_UI_PUBLIC_ACTIONS)[number],
      fields: Record<string, unknown>,
    ) => {
      if (!state) return;
      setPending(action);
      setError(null);
      try {
        const payload = buildTransitionPayload({
          idempotencyKey: newIdempotencyKey(),
          expectedRevision: state.revision,
          action,
          fields,
        });
        const result = await transitionBuffettRun(state.runId, payload);
        setState(result.state);
      } catch (e) {
        setError(e as BuffettErrorView);
      } finally {
        setPending(null);
      }
    },
    [state],
  );

  const sidePanel = state ? (
    <div className="space-y-3 text-[11px]" aria-label="运行元数据">
      <div className={CARD} style={CARD_BORDER}>
        <h3 className="mb-2 text-[12px] font-semibold">运行标识</h3>
        <dl className="space-y-1">
          <div><dt style={{ color: "var(--soft)" }}>runId</dt><dd className="num break-all">{state.runId}</dd></div>
          <div><dt style={{ color: "var(--soft)" }}>revision</dt><dd className="num" data-testid="revision">{state.revision}</dd></div>
          <div><dt style={{ color: "var(--soft)" }}>reportStatus</dt><dd>{REPORT_STATUS_TEXT[state.reportStatus]}</dd></div>
          <div><dt style={{ color: "var(--soft)" }}>inputSchemaVersion</dt><dd className="num">{state.inputSchemaVersion}</dd></div>
        </dl>
      </div>
      <div className={CARD} style={CARD_BORDER}>
        <h3 className="mb-2 text-[12px] font-semibold">版本元组</h3>
        <dl className="space-y-1">
          <div><dt style={{ color: "var(--soft)" }}>skillVersion</dt><dd className="num">{state.version.skillVersion}</dd></div>
          <div><dt style={{ color: "var(--soft)" }}>engineVersion</dt><dd className="num">{state.version.engineVersion}</dd></div>
          <div><dt style={{ color: "var(--soft)" }}>inputSchemaVersion</dt><dd className="num">{state.version.inputSchemaVersion}</dd></div>
          <div><dt style={{ color: "var(--soft)" }}>outputSchemaVersion</dt><dd className="num">{state.version.outputSchemaVersion}</dd></div>
        </dl>
      </div>
      <div className={CARD} style={CARD_BORDER}>
        <h3 className="mb-2 text-[12px] font-semibold">审计状态</h3>
        <p data-testid="audit-summary">
          已记录 {state.transitions.length} 次转移；最新阶段 {state.phase}。
        </p>
        <button type="button" onClick={() => void safeRefresh()} className={`${BUTTON_CLASS} mt-2`} style={BUTTON_GHOST} disabled={pending !== null}>
          {pending === "refresh" ? "刷新中…" : "刷新状态（GET）"}
        </button>
      </div>
    </div>
  ) : undefined;

  return (
    <PlaygroundShell
      title="Buffett 工作流推演台"
      skillId="investment.buffett-system-flow"
      version={version}
      runStatus={runStatus}
      sidePanel={sidePanel}
    >
      <div role="status" aria-live="polite" className="sr-only">
        {pending ? `操作进行中：${pending}` : state ? `当前阶段 ${state.phase}，revision ${state.revision}` : "尚未创建运行"}
      </div>
      {error ? <ErrorRegion error={error} onSafeRefresh={state ? () => void safeRefresh() : null} /> : null}

      {!state ? (
        <CreateForm draft={draft} setDraft={setDraft} pending={pending === "create"} onSubmit={() => void submitCreate()} />
      ) : (
        <div className="space-y-5">
          {/* P0-P5 步进器（服务端 phase 驱动） */}
          <Section title="阶段（服务端状态驱动）">
            <ol className="flex flex-wrap gap-2" aria-label="P0 至 P5 阶段">
              {PHASES.map((phase) => (
                <li
                  key={phase}
                  aria-current={state.phase === phase ? "step" : undefined}
                  className="rounded-full px-3 py-1 text-[11px] font-semibold"
                  style={{
                    border: "1px solid var(--border)",
                    color: phase === state.phase ? "var(--paper)" : "var(--soft)",
                    background: phase === state.phase ? "var(--ink)" : "transparent",
                  }}
                >
                  {phase} · {PHASE_TITLES[phase]}
                </li>
              ))}
            </ol>
          </Section>

          {/* 主体与研究文本（惰性展示） */}
          <Section title="主体与研究输入（服务端回显）">
            <dl className="grid gap-2 text-[12px] sm:grid-cols-2">
              <div><dt className={LABEL_CLASS}>entityId / entityName</dt><dd>{state.subject ? `${state.subject.entityId} / ${state.subject.entityName}` : "—"}</dd></div>
              <div><dt className={LABEL_CLASS}>valuationDate / currency / unit</dt><dd className="num">{state.subject ? `${state.subject.valuationDate} / ${state.subject.currency}${state.subject.unit ? ` / ${state.subject.unit}` : ""}` : "—"}</dd></div>
              <div><dt className={LABEL_CLASS}>researchObjective</dt><dd>{state.researchObjective || "—"}</dd></div>
              <div><dt className={LABEL_CLASS}>researchScope</dt><dd>{state.researchScope || "—"}</dd></div>
            </dl>
            {state.knownLimitations.length > 0 ? (
              <ul className="mt-2 list-disc pl-5 text-[12px]" aria-label="已知局限">
                {state.knownLimitations.map((item) => <li key={item}>{item}</li>)}
              </ul>
            ) : null}
            <div className="mt-3">
              <button type="button" className={BUTTON_CLASS} style={BUTTON_GHOST} disabled={pending !== null}
                onClick={() => void runTransition("COMPLETE_IDENTITY", {})}>
                确认主体身份（COMPLETE_IDENTITY）
              </button>
            </div>
          </Section>

          {/* 证据表 */}
          <Section title="证据记录">
            <EvidenceTable evidence={state.evidence} />
          </Section>

          {/* Gates */}
          <Section title="门禁（G2 / G3）">
            <div className="grid gap-3 sm:grid-cols-2">
              {(["G2", "G3"] as const).map((gateId) => {
                const gate = state.gates.find((g) => g.gate === gateId);
                return (
                  <div key={gateId} className="rounded-xl p-3" style={{ border: "1px solid var(--border-soft)" }} data-testid={`gate-${gateId}`}>
                    <div className="mb-2 flex items-center justify-between">
                      <h3 className="text-[13px] font-semibold">门禁 {gateId}</h3>
                      <StatusPill tone={gate?.status === "pass" ? "pass" : gate?.status === "fail" ? "fail" : "muted"}>
                        {gate?.status === "pass" ? "通过" : gate?.status === "fail" ? "未通过" : "未执行"}
                      </StatusPill>
                    </div>
                    {gate && gate.items.length > 0 ? (
                      <ul className="space-y-1 text-[11px]" aria-label={`${gateId} 检查项`}>
                        {gate.items.map((item) => (
                          <li key={item.id} style={{ color: item.status === "fail" ? "var(--negative)" : undefined }}>
                            [{item.status}] {item.id}：{item.message}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-[11px]" style={{ color: "var(--muted)" }}>暂无检查项。</p>
                    )}
                    <button type="button" className={`${BUTTON_CLASS} mt-3`} style={BUTTON_GHOST} disabled={pending !== null}
                      onClick={() => void runTransition(gateId === "G2" ? "PASS_G2" : "PASS_G3", {})}>
                      请求评估 {gateId}（{gateId === "G2" ? "PASS_G2" : "PASS_G3"}）
                    </button>
                  </div>
                );
              })}
            </div>
            <p className="mt-2 text-[11px]" style={{ color: "var(--soft)" }}>
              门禁结论完全由服务端判定；本工作台不会自动通过任何门禁。
            </p>
          </Section>

          {/* 阻断项 */}
          <Section title="阻断项（blockers）">
            {state.blockers.length === 0 ? (
              <p className="text-[12px]" style={{ color: "var(--muted)" }}>当前无阻断项。</p>
            ) : (
              <ul className="list-disc pl-5 text-[12px]" aria-label="阻断项列表" data-testid="blockers">
                {state.blockers.map((blocker) => (
                  <li key={blocker.code}><span className="num">{blocker.code}</span>：{blocker.message}</li>
                ))}
              </ul>
            )}
          </Section>

          {/* 技能选择 + 子运行 */}
          <Section title="技能与子运行">
            <fieldset className="rounded-xl p-3" style={{ border: "1px solid var(--border-soft)" }}>
              <legend className="px-1 text-[11px]" style={{ color: "var(--soft)" }}>SELECT_SKILLS（仅限已登记下游）</legend>
              <div className="flex flex-wrap gap-3">
                {downstream.map((link) => (
                  <label key={link.skillId} className="flex items-center gap-2 text-[12px]">
                    <input
                      type="checkbox"
                      checked={selectedSkills.includes(link.skillId) || state.selectedSkillIds.includes(link.skillId)}
                      disabled={pending !== null}
                      onChange={(event) => {
                        setSelectedSkills((prev) =>
                          event.target.checked ? [...prev, link.skillId] : prev.filter((id) => id !== link.skillId),
                        );
                      }}
                    />
                    {link.label}（{link.skillId}）
                  </label>
                ))}
              </div>
              <button type="button" className={`${BUTTON_CLASS} mt-3`} style={BUTTON_GHOST} disabled={pending !== null}
                onClick={() => void runTransition("SELECT_SKILLS", { skillIds: selectedSkills })}>
                提交技能选择（SELECT_SKILLS）
              </button>
            </fieldset>

            <fieldset className="mt-3 rounded-xl p-3" style={{ border: "1px solid var(--border-soft)" }}>
              <legend className="px-1 text-[11px]" style={{ color: "var(--soft)" }}>CREATE_CHILD_RUN（childRunId 每次点击生成）</legend>
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label className={LABEL_CLASS} htmlFor="child-skill">skill</label>
                  <select id="child-skill" className={INPUT_CLASS} style={INPUT_STYLE} value={childSkillId} disabled={pending !== null} onChange={(e) => setChildSkillId(e.target.value)}>
                    {downstream.map((link) => <option key={link.skillId} value={link.skillId}>{link.skillId}</option>)}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="child-mode">mode</label>
                  <select id="child-mode" className={INPUT_CLASS} style={INPUT_STYLE} value={childMode} disabled={pending !== null} onChange={(e) => setChildMode(e.target.value as ChildRunModeUi)}>
                    <option value="draft">draft</option><option value="sandbox">sandbox</option><option value="final">final</option>
                  </select>
                </div>
                <button type="button" className={BUTTON_CLASS} style={BUTTON_GHOST} disabled={pending !== null}
                  onClick={() => void runTransition("CREATE_CHILD_RUN", { childRunId: newChildRunId(), skillId: childSkillId, mode: childMode })}>
                  创建子运行（CREATE_CHILD_RUN）
                </button>
              </div>
            </fieldset>

            <fieldset className="mt-3 rounded-xl p-3" style={{ border: "1px solid var(--border-soft)" }}>
              <legend className="px-1 text-[11px]" style={{ color: "var(--soft)" }}>ATTACH_CHILD_RUN（回填外部模型运行结果）</legend>
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label className={LABEL_CLASS} htmlFor="attach-child">childRunId</label>
                  <select id="attach-child" className={INPUT_CLASS} style={INPUT_STYLE} value={attachChildId} disabled={pending !== null || state.childRuns.length === 0} onChange={(e) => setAttachChildId(e.target.value)}>
                    <option value="">请选择…</option>
                    {state.childRuns.map((child) => <option key={child.childRunId} value={child.childRunId}>{child.childRunId}</option>)}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="attach-status">status</label>
                  <select id="attach-status" className={INPUT_CLASS} style={INPUT_STYLE} value={attachStatus} disabled={pending !== null} onChange={(e) => setAttachStatus(e.target.value as ChildRunStatusUi)}>
                    <option value="created">created</option><option value="running">running</option><option value="succeeded">succeeded</option><option value="failed">failed</option>
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="attach-terminal-share">terminalShare（0-1，可选）</label>
                  <input id="attach-terminal-share" className={INPUT_CLASS} style={INPUT_STYLE} value={attachTerminalShare} disabled={pending !== null} onChange={(e) => setAttachTerminalShare(e.target.value)} inputMode="decimal" />
                </div>
                <button type="button" className={BUTTON_CLASS} style={BUTTON_GHOST}
                  disabled={pending !== null || attachChildId === "" || !attachChecksParse.ok}
                  onClick={() => {
                    if (!attachChecksParse.ok) return;
                    const share = attachTerminalShare.trim();
                    void runTransition("ATTACH_CHILD_RUN", {
                      childRunId: attachChildId,
                      status: attachStatus,
                      // 用户提供了至少一条检查时才提交 checks；零行则整体省略（不代填 pass）。
                      ...(attachChecks.length === 0 ? {} : { checks: attachChecksParse.checks }),
                      ...(share === "" ? {} : { terminalShare: Number(share) }),
                    });
                  }}>
                  回填子运行（ATTACH_CHILD_RUN）
                </button>
              </div>

              <div className="mt-4">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <h4 className="text-[12px] font-semibold">检查项（checks，可选 0 条或多条）</h4>
                  <button
                    type="button"
                    className={BUTTON_CLASS}
                    style={BUTTON_GHOST}
                    disabled={pending !== null}
                    onClick={() => setAttachChecks([...attachChecks, { ...EMPTY_AUDIT_CHECK_DRAFT }])}
                  >
                    添加检查行
                  </button>
                </div>
                {attachChecks.length === 0 ? (
                  <p className="text-[11px]" style={{ color: "var(--muted)" }} data-testid="attach-checks-empty">
                    未提供检查项：提交时省略 checks 字段，服务端不做任何代填。
                  </p>
                ) : (
                  <div className="space-y-3">
                    {attachChecks.map((row, index) => {
                      const setCheckRow = (patch: Partial<AuditCheckDraft>) =>
                        setAttachChecks(attachChecks.map((r, i) => (i === index ? { ...r, ...patch } : r)));
                      return (
                        <fieldset key={index} className="rounded-xl p-3" style={{ border: "1px solid var(--border-soft)" }}>
                          <legend className="px-1 text-[11px]" style={{ color: "var(--soft)" }}>检查 {index + 1}</legend>
                          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                            <div><label className={LABEL_CLASS} htmlFor={`check-${index}-id`}>id</label>
                              <input id={`check-${index}-id`} className={INPUT_CLASS} style={INPUT_STYLE} value={row.id} disabled={pending !== null} onChange={(e) => setCheckRow({ id: e.target.value })} /></div>
                            <div><label className={LABEL_CLASS} htmlFor={`check-${index}-scope`}>scope</label>
                              <select id={`check-${index}-scope`} className={INPUT_CLASS} style={INPUT_STYLE} value={row.scope} disabled={pending !== null} onChange={(e) => setCheckRow({ scope: e.target.value as AuditCheckDraft["scope"] })}>
                                <option value="source">source</option><option value="engine">engine</option><option value="run">run</option>
                              </select></div>
                            <div><label className={LABEL_CLASS} htmlFor={`check-${index}-severity`}>severity</label>
                              <select id={`check-${index}-severity`} className={INPUT_CLASS} style={INPUT_STYLE} value={row.severity} disabled={pending !== null} onChange={(e) => setCheckRow({ severity: e.target.value as AuditCheckDraft["severity"] })}>
                                <option value="info">info</option><option value="warning">warning</option><option value="error">error</option>
                              </select></div>
                            <div><label className={LABEL_CLASS} htmlFor={`check-${index}-status`}>status</label>
                              <select id={`check-${index}-status`} className={INPUT_CLASS} style={INPUT_STYLE} value={row.status} disabled={pending !== null} onChange={(e) => setCheckRow({ status: e.target.value as AuditCheckDraft["status"] })}>
                                <option value="pass">pass</option><option value="fail">fail</option><option value="not-run">not-run</option>
                              </select></div>
                            <div className="lg:col-span-2"><label className={LABEL_CLASS} htmlFor={`check-${index}-message`}>message</label>
                              <input id={`check-${index}-message`} className={INPUT_CLASS} style={INPUT_STYLE} value={row.message} disabled={pending !== null} onChange={(e) => setCheckRow({ message: e.target.value })} /></div>
                            <div className="flex items-end">
                              <label className="flex items-center gap-2 text-[12px]">
                                <input
                                  type="checkbox"
                                  id={`check-${index}-blocking`}
                                  checked={row.blocking}
                                  disabled={pending !== null}
                                  onChange={(e) => setCheckRow({ blocking: e.target.checked })}
                                />
                                blocking
                              </label>
                            </div>
                            <div><label className={LABEL_CLASS} htmlFor={`check-${index}-observed`}>observed（可选）</label>
                              <input id={`check-${index}-observed`} className={INPUT_CLASS} style={INPUT_STYLE} value={row.observed} disabled={pending !== null} onChange={(e) => setCheckRow({ observed: e.target.value })} /></div>
                            <div><label className={LABEL_CLASS} htmlFor={`check-${index}-expected`}>expected（可选）</label>
                              <input id={`check-${index}-expected`} className={INPUT_CLASS} style={INPUT_STYLE} value={row.expected} disabled={pending !== null} onChange={(e) => setCheckRow({ expected: e.target.value })} /></div>
                            <div><label className={LABEL_CLASS} htmlFor={`check-${index}-tolerance`}>tolerance（非负数字，可选）</label>
                              <input id={`check-${index}-tolerance`} className={INPUT_CLASS} style={INPUT_STYLE} value={row.tolerance} disabled={pending !== null} onChange={(e) => setCheckRow({ tolerance: e.target.value })} inputMode="decimal" /></div>
                          </div>
                          <button
                            type="button"
                            className={`${BUTTON_CLASS} mt-3`}
                            style={BUTTON_GHOST}
                            disabled={pending !== null}
                            onClick={() => setAttachChecks(attachChecks.filter((_, i) => i !== index))}
                          >
                            删除检查行 {index + 1}
                          </button>
                        </fieldset>
                      );
                    })}
                  </div>
                )}
                {!attachChecksParse.ok ? (
                  <p role="alert" className="mt-2 text-[11px]" style={{ color: "var(--negative)" }} data-testid="attach-checks-error">
                    {attachChecksParse.error}
                  </p>
                ) : null}
              </div>
            </fieldset>

            <div className="mt-4">
              <h3 className="mb-2 text-[13px] font-semibold">子运行列表</h3>
              {state.childRuns.length === 0 ? (
                <p className="text-[12px]" style={{ color: "var(--muted)" }}>暂无子运行。</p>
              ) : (
                <ul className="space-y-2" aria-label="子运行列表" data-testid="child-runs">
                  {state.childRuns.map((child) => {
                    const href = childHandoffHref(downstream, state, child);
                    return (
                      <li key={child.childRunId} className="rounded-xl p-3 text-[12px]" style={{ border: "1px solid var(--border-soft)" }}>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="num">{child.childRunId}</span>
                          <StatusPill tone={child.status === "succeeded" ? "pass" : child.status === "failed" ? "fail" : "muted"}>{child.status}</StatusPill>
                          <span className="rounded-full px-2 py-0.5 text-[10px]" style={{ border: "1px solid var(--border)", color: "var(--muted)" }}>{child.mode}</span>
                          <span>{child.skillId}</span>
                          {child.terminalShare !== undefined ? <span className="num">terminalShare {child.terminalShare}</span> : null}
                          {href ? (
                            <a className="font-semibold underline" href={href} data-testid="child-handoff-link">
                              前往模型工作台 →
                            </a>
                          ) : child.status === "failed" ? (
                            <span style={{ color: "var(--muted)" }}>失败子运行不提供持久移交</span>
                          ) : null}
                        </div>
                        {child.checks.length > 0 ? (
                          <ul className="mt-1 list-disc pl-5 text-[11px]" aria-label="子运行检查">
                            {child.checks.map((check) => (
                              <li key={check.id} style={{ color: check.status === "fail" ? "var(--negative)" : undefined }}>
                                [{check.status}] {check.id}：{check.message}
                              </li>
                            ))}
                          </ul>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
              <div className="mt-3">
                <button type="button" className={BUTTON_CLASS} style={BUTTON_GHOST} disabled={pending !== null}
                  onClick={() => void runTransition("ENTER_P4", {})}>
                  进入 P4（ENTER_P4）
                </button>
              </div>
            </div>
          </Section>

          {/* 熔断器（固定顺序 T4,T1,T2,T3,T5,T6,T7,T8） */}
          <Section title="熔断器（固定顺序）">
            <ol className="space-y-2" aria-label="熔断器列表（固定顺序）" data-testid="breakers">
              {BREAKER_UI_ORDER.map((breakerId: BreakerUiId) => {
                const record = state.breakers.find((b) => b.breakerId === breakerId);
                const isNext = nextBreakerToRecord(state) === breakerId;
                return (
                  <li key={breakerId} className="rounded-xl p-3 text-[12px]" style={{ border: "1px solid var(--border-soft)" }}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="num font-semibold">{breakerId}</span>
                      <span>{BREAKER_UI_LABELS[breakerId]}</span>
                      {record ? (
                        <StatusPill tone={record.status === "pass" ? "pass" : "fail"}>
                          {record.status === "pass" ? "未触发" : "已触发"}
                        </StatusPill>
                      ) : (
                        <StatusPill tone="muted">未记录</StatusPill>
                      )}
                      {record?.note ? <span style={{ color: "var(--soft)" }}>备注：{record.note}</span> : null}
                    </div>
                    {isNext ? (
                      <div className="mt-2 flex flex-wrap items-end gap-2">
                        <div>
                          <label className={LABEL_CLASS} htmlFor={`breaker-${breakerId}-status`}>判定</label>
                          <select id={`breaker-${breakerId}-status`} className={INPUT_CLASS} style={INPUT_STYLE} value={breakerStatus} disabled={pending !== null} onChange={(e) => setBreakerStatus(e.target.value as "pass" | "fail")}>
                            <option value="pass">pass（未触发）</option><option value="fail">fail（已触发）</option>
                          </select>
                        </div>
                        <div>
                          <label className={LABEL_CLASS} htmlFor={`breaker-${breakerId}-note`}>备注（可选）</label>
                          <input id={`breaker-${breakerId}-note`} className={INPUT_CLASS} style={INPUT_STYLE} value={breakerNote} disabled={pending !== null} onChange={(e) => setBreakerNote(e.target.value)} />
                        </div>
                        <button type="button" className={BUTTON_CLASS} style={BUTTON_GHOST} disabled={pending !== null}
                          onClick={() => void runTransition("RECORD_BREAKER", {
                            breakerId,
                            status: breakerStatus,
                            ...(breakerNote.trim() === "" ? {} : { note: breakerNote }),
                          })}>
                          记录 {breakerId}（RECORD_BREAKER）
                        </button>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ol>
            <p className="mt-2 text-[11px]" style={{ color: "var(--soft)" }}>
              录制按固定顺序开放；服务端仍会拒绝乱序提交（BREAKER_OUT_OF_ORDER）。
            </p>
          </Section>

          {/* 局限与豁免 */}
          <Section title="局限（limitations）与 G3 豁免（override）">
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-[240px] flex-1">
                <label className={LABEL_CLASS} htmlFor="limitation-text">新增局限</label>
                <input id="limitation-text" className={INPUT_CLASS} style={INPUT_STYLE} value={limitationText} disabled={pending !== null} onChange={(e) => setLimitationText(e.target.value)} />
              </div>
              <button type="button" className={BUTTON_CLASS} style={BUTTON_GHOST} disabled={pending !== null || limitationText.trim() === ""}
                onClick={() => void runTransition("RECORD_LIMITATION", { text: limitationText })}>
                记录局限（RECORD_LIMITATION）
              </button>
            </div>
            {state.limitations.length > 0 ? (
              <ul className="mt-3 list-disc pl-5 text-[12px]" aria-label="已记录局限">
                {state.limitations.map((item, index) => <li key={index}>{item}</li>)}
              </ul>
            ) : null}

            <fieldset className="mt-4 rounded-xl p-3" style={{ border: "1px solid var(--border-soft)" }}>
              <legend className="px-1 text-[11px]" style={{ color: "var(--soft)" }}>OVERRIDE_G3（操作者由服务端会话派生）</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className={LABEL_CLASS} htmlFor="override-reason">豁免理由</label>
                  <textarea id="override-reason" rows={2} className={INPUT_CLASS} style={INPUT_STYLE} value={overrideReason} disabled={pending !== null} onChange={(e) => setOverrideReason(e.target.value)} />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="override-timestamp">时间戳（本地时间转 ISO 8601）</label>
                  <input id="override-timestamp" type="datetime-local" className={INPUT_CLASS} style={INPUT_STYLE} value={overrideTimestamp} disabled={pending !== null} onChange={(e) => setOverrideTimestamp(e.target.value)} />
                </div>
                <div className="sm:col-span-2">
                  <label className={LABEL_CLASS} htmlFor="override-risks">剩余风险（每行一条）</label>
                  <textarea id="override-risks" rows={2} className={INPUT_CLASS} style={INPUT_STYLE} value={overrideRisksText} disabled={pending !== null} onChange={(e) => setOverrideRisksText(e.target.value)} />
                </div>
              </div>
              <button type="button" className={`${BUTTON_CLASS} mt-3`} style={BUTTON_GHOST}
                disabled={pending !== null || overrideReason.trim() === "" || overrideTimestamp === ""}
                onClick={() => {
                  const timestamp = new Date(overrideTimestamp).toISOString();
                  void runTransition("OVERRIDE_G3", {
                    timestamp,
                    reason: overrideReason,
                    remainingRisks: overrideRisksText.split("\n").map((l) => l.trim()).filter((l) => l !== ""),
                  });
                }}>
                提交 G3 豁免（OVERRIDE_G3）
              </button>
            </fieldset>

            {state.overrides.length > 0 ? (
              <ul className="mt-3 space-y-1 text-[12px]" aria-label="已记录豁免">
                {state.overrides.map((override, index) => (
                  <li key={index}>
                    <span className="num">{override.timestamp}</span> — {override.reason}
                    {override.remainingRisks.length > 0 ? `（剩余风险：${override.remainingRisks.join("；")}）` : ""}
                  </li>
                ))}
              </ul>
            ) : null}
          </Section>
        </div>
      )}
    </PlaygroundShell>
  );
}

export default BuffettFlowWorkbench;
