/**
 * WP-2D：Buffett workflow playground 版本元组（cycle-free 叶子模块）。
 *
 * 受保护内核 definition.ts 在初始化期静态读取 lib/playground/registry 的
 * 下游 skill 常量，因此 registry 不得（静态或动态）反向 import 内核 ——
 * 否则循环依赖在 bundler interop 下会把未初始化绑定静默捕获为 undefined。
 * 本模块以同一规范清单 + 同一 canonical JSON + 同一 SHA-256 确定性重导出
 * 已验收的 BUFFETT_WORKFLOW_VERSION；与内核常量的逐位相等由
 * tests/playground/registry.test.ts 强制（任何内核清单演进必须同步此处）。
 */
import { sha256HexSync } from "@/lib/engine/models/cxmt-double-band/hash";
import type { VersionTuple } from "./types";

/** 与内核 definition.canonicalJson 语义一致：键排序 + 标准 JSON 标量编码。 */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const keys = Object.keys(value as Record<string, unknown>).sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`)
    .join(",")}}`;
}

/** 与 BUFFETT_WORKFLOW_MANIFEST 逐字段一致（registry.test 钉死相等性）。 */
const BUFFETT_PLAYGROUND_MANIFEST = {
  workflowId: "buffett-system-flow",
  skillId: "investment.buffett-system-flow",
  skillVersion: "0.1.0",
  engineVersion: "0.1.0",
  inputSchemaVersion: "1.0.0",
  outputSchemaVersion: "1.0.0",
  breakerOrder: ["T4", "T1", "T2", "T3", "T5", "T6", "T7", "T8"],
  terminalShareLimit: 0.95,
  allowedChildSkills: [
    "equity.valuation-model-core",
    "equity.cxmt-double-band",
    "equity.blth-dcf",
  ],
} as const;

/** 等值于内核 BUFFETT_WORKFLOW_VERSION（0.1.0 engine/skill + 规范 sha256 digest）。 */
export const BUFFETT_PLAYGROUND_VERSION: VersionTuple = {
  skillVersion: BUFFETT_PLAYGROUND_MANIFEST.skillVersion,
  engineVersion: BUFFETT_PLAYGROUND_MANIFEST.engineVersion,
  inputSchemaVersion: BUFFETT_PLAYGROUND_MANIFEST.inputSchemaVersion,
  outputSchemaVersion: BUFFETT_PLAYGROUND_MANIFEST.outputSchemaVersion,
  releaseDigest: `sha256:${sha256HexSync(canonicalJson(BUFFETT_PLAYGROUND_MANIFEST))}`,
};
