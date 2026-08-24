/**
 * Release 清单加载器（Increment 1）。
 *
 * 纯静态：只读取打包进来的 `releases.json`，**不使用 Node fs/crypto**，因此对
 * edge 运行时安全（compute 路由经 registry 间接依赖本模块）。摘要的**重算校验**
 * 属于测试/构建期不变量（见 tests/support/engineDigest.ts + tests/versions），
 * 不在运行路径内。
 *
 * 版本 VALUES 已由 owner B1/Q5 定稿（2026-07-12，manifest.version_decision）；
 * 本加载器与所有机制对具体版本号取值无关（value-agnostic）。
 */
import releasesData from "./releases.json";
import type { ComputeResult, Inputs } from "./types";
import { toLegacyBlth100Result } from "./models/blth-dcf/legacy-1.0.0";
import { toCore090Result } from "./models/valuation-model-core/frozen-0.9.0";

export interface VerificationMaturity {
  excel_verified: number;
  characterization: number;
  invariant_only: number;
  uncovered: number;
}

export interface ReleaseRecord {
  modelId: string;
  version: string;
  status: "active" | "retired";
  supersedes: string | null;
  verificationMaturity: VerificationMaturity;
  inputSchemaVersion: string;
  outputSchemaVersion: string;
  engineArtifactDigest: string;
  sharedEngineDigest: string;
  sourceCommitSha: string;
  releasedAt: string;
  changelog: string;
}

export interface ReleasesManifest {
  schema: string;
  provisional?: boolean;
  provisional_reason?: string;
  /** owner B1/Q5 定稿记录（取代 provisional 标注）。 */
  version_decision?: string;
  sharedEngineFiles: string[];
  sourceCommitSha: string;
  releases: ReleaseRecord[];
}

const manifest = releasesData as ReleasesManifest;

/** 全部 release 行（active 与将来的 retired）。 */
export function listReleases(): ReleaseRecord[] {
  return manifest.releases;
}

/** 整份清单（含 provisional 标注、共享文件清单）。 */
export function getManifest(): ReleasesManifest {
  return manifest;
}

/** 版本号取值是否为临时（等待 owner B1 复核）。 */
export function isProvisional(): boolean {
  return manifest.provisional === true;
}

/** 某模型当前 active 的 release；找不到返回 undefined。 */
export function getActiveRelease(modelId: string): ReleaseRecord | undefined {
  return manifest.releases.find((r) => r.modelId === modelId && r.status === "active");
}

/** 某模型某具体版本的 release 行。 */
export function getRelease(modelId: string, version: string): ReleaseRecord | undefined {
  return manifest.releases.find((r) => r.modelId === modelId && r.version === version);
}

export type ResolvedModule =
  | { status: "live"; modelId: string; version: string }
  | { status: "frozen"; modelId: string; version: string }
  | { status: "unavailable"; modelId: string; version: string; reason: string };

/**
 * 已冻结（copy-on-release）模块登记表（Fix-1，复审修复）。
 *
 * blth-dcf@1.0.0 是首个被后续版本（1.1.0 审计加固层）取代的 release：它保持
 * 不可变（原始 digest/changelog/legacy 结果形状），replay 按存储版本路由到
 * `frozen`——用当前引擎计算后经 legacy 形状投影比对，绝不 fall-through 到
 * 新结果形状制造假 drift，也绝不把新代码结果冒充旧版本（fail-closed 之外的
 * 第三条路：形状等价投影，数值逐位不变）。
 */
const FROZEN_MODULES: Record<string, true> = {
  "blth-dcf@1.0.0": true,
  // valuation-model-core@0.9.0（WP-23 0.10.0 发布起 retired）：活引擎已实现真三表，
  // 结果形状/数值均不同于 0.9.0，重放经自包含冻结快照逐位重算（绝不 fall-through
  // 到 0.10.0 代码制造假 drift / 假 unavailable）。
  "valuation-model-core@0.9.0": true,
};

/**
 * 冻结版本的结果重放器。签名拿到保留的 effectiveInput 与 live 引擎 compute：
 *  - blth-dcf@1.0.0：live 计算 + legacy 形状投影（数值与 1.0.0 发布时逐位一致）；
 *  - valuation-model-core@0.9.0：完全绕过 live 引擎，用 0.9.0 冻结快照管线
 *    （compute + 审计层 additive 组装）从 effectiveInput 逐位重算。
 */
export type FrozenResultAdapter = (
  inputs: Inputs,
  computeLive: (inputs: Inputs) => ComputeResult,
) => ComputeResult;

const FROZEN_RESULT_ADAPTERS: Record<string, FrozenResultAdapter> = {
  "blth-dcf@1.0.0": (inputs, computeLive) => toLegacyBlth100Result(computeLive(inputs)),
  "valuation-model-core@0.9.0": (inputs) => toCore090Result(inputs),
};

/** 冻结版本的结果重放器；非冻结版本返回 undefined。 */
export function getFrozenResultAdapter(
  modelId: string,
  version: string,
): FrozenResultAdapter | undefined {
  return FROZEN_RESULT_ADAPTERS[`${modelId}@${version}`];
}

/**
 * 把 (modelId, version) 解析到一个可执行模块来源。
 *
 * **Fail-closed（架构 ADR-002 / checker S2）**：只有 active 版本能解析为 `live`
 * （当前活模块）。任何缺少冻结模块的非 active 版本一律解析为 `unavailable`，
 * **绝不** fall-through 到当前代码——否则旧版本 replay 会执行新公式却报告
 * “identical”，是最坏的失败模式（spec FR-H6）。
 */
export function resolveModule(modelId: string, version: string): ResolvedModule {
  const active = getActiveRelease(modelId);
  if (active && active.version === version) {
    return { status: "live", modelId, version };
  }
  const frozenKey = `${modelId}@${version}`;
  if (FROZEN_MODULES[frozenKey]) {
    return { status: "frozen", modelId, version };
  }
  return {
    status: "unavailable",
    modelId,
    version,
    reason: `no frozen module for ${modelId}@${version}; only the active version resolves to live code (fail-closed)`,
  };
}
