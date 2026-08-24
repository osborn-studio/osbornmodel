/**
 * WP-13：共享工作台页面外壳（规格 §3.4 共享页面骨架）。
 *
 * 纯展示组件：只排布头部版本信息、三个内容区域与底部免责声明，
 * 不包含任何计算、数据获取或引擎逻辑。四个工作台共用本外壳。
 */
import type { ReactNode } from "react";
import type { VersionTuple } from "@/lib/playground/types";

export interface PlaygroundShellProps {
  title: string;
  /** Skill 身份（如 equity.cxmt-double-band），用于 aria 与头部展示。 */
  skillId: string;
  version: VersionTuple;
  /** 运行状态徽标；由调用方的状态机/结果给出。 */
  runStatus?: "idle" | "running" | "succeeded" | "blocked" | "failed";
  /** 右侧运行元数据/警告区域（规格 §3.4 右栏）。 */
  sidePanel?: ReactNode;
  /** 中部主内容（预测/估值/敏感性/校验/来源等 tabs）。 */
  children: ReactNode;
}

const RUN_STATUS_TEXT: Record<NonNullable<PlaygroundShellProps["runStatus"]>, string> = {
  idle: "未运行",
  running: "运行中",
  succeeded: "已完成",
  blocked: "已阻断",
  failed: "失败",
};

export function PlaygroundShell({
  title, skillId, version, runStatus = "idle", sidePanel, children,
}: PlaygroundShellProps) {
  return (
    <div>
      <header
        className="mb-5 rounded-2xl bg-white p-5"
        style={{ border: "1px solid var(--border)" }}
        aria-label={`${title} 运行元数据`}
      >
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div>
            <p className="num mb-1 text-[10px] font-semibold tracking-[.14em]" style={{ color: "var(--gold)" }}>
              {skillId}
            </p>
            <h1 className="font-display text-2xl font-semibold">{title}</h1>
          </div>
          <dl className="flex flex-wrap items-end gap-x-6 gap-y-2 text-[11px]" aria-label="版本元组">
            <div><dt className="mb-0.5" style={{ color: "var(--soft)" }}>Skill 版本</dt><dd className="num font-semibold">{version.skillVersion}</dd></div>
            <div><dt className="mb-0.5" style={{ color: "var(--soft)" }}>引擎版本</dt><dd className="num font-semibold">{version.engineVersion}</dd></div>
            {version.sourceModelVersion ? (
              <div><dt className="mb-0.5" style={{ color: "var(--soft)" }}>源模型</dt><dd className="num font-semibold">{version.sourceModelVersion}</dd></div>
            ) : null}
            <div>
              <dt className="mb-0.5" style={{ color: "var(--soft)" }}>运行状态</dt>
              <dd>
                <span
                  role="status"
                  className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                  style={{
                    color: runStatus === "failed" ? "var(--negative)" : "var(--positive)",
                    border: `1px solid var(--border)`,
                  }}
                >
                  {RUN_STATUS_TEXT[runStatus]}
                </span>
              </dd>
            </div>
          </dl>
        </div>
      </header>
      <div className={sidePanel ? "grid items-start gap-5 lg:grid-cols-[1fr_320px]" : undefined}>
        <main className="min-w-0">{children}</main>
        {sidePanel ? <aside className="min-w-0">{sidePanel}</aside> : null}
      </div>
      <p className="mt-5 text-center text-[11px]" style={{ color: "var(--soft)" }}>
        仅用于情景分析与模型审计，不构成投资建议或最终投资决策。
      </p>
    </div>
  );
}

export default PlaygroundShell;
