/**
 * 测试专用：从磁盘上的活文件重算 release 清单摘要（AC-01/AC-02）。
 *
 * 摘要算法（架构 ADR-002）：对 **路径排序** 后的每个文件，拼接
 *   `<relPath> "\n" <newline-normalized raw UTF-8 content> "\n"`
 * 再对整段做 SHA-256（复用 lib/engine/digest 的 crypto.subtle 实现）。
 * 使用原始源字节（换行归一）而非 JCS——JCS 只用于 JSON 值，不用于源文本（checker S1）。
 *
 * 仅测试 / 构建期使用 Node `fs`；versions.ts 运行时加载器绝不 import 本模块，
 * 因此 edge 打包不受影响。
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { sha256Hex } from "@/lib/engine/digest";

/** portal-v2 根目录（本文件位于 tests/support/）。 */
const PORTAL_ROOT = path.resolve(__dirname, "../..");

/** 某模型的三份源文件（相对 portal-v2 根，路径排序前的自然序）。 */
export function modelFiles(modelId: string): string[] {
  const base = `lib/engine/models/${modelId}`;
  const files = [`${base}/definition.ts`, `${base}/defaults.ts`, `${base}/compute.ts`];
  // blth-dcf 自 WP-28 起增加 audit.ts（跨字段校验 + 分层审计层）；复审修复起增加
  // legacy-1.0.0.ts（冻结 1.0.0 结果形状投影，参与 replay）——均纳入 artifact 摘要闭包。
  if (modelId === "blth-dcf") files.push(`${base}/audit.ts`, `${base}/legacy-1.0.0.ts`);
  // valuation-model-core 无独立 defaults.ts（defaults 内嵌 compute.ts），但有独立的
  // validation.ts（compute 前置校验）与 index.ts（barrel）——均纳入 artifact 摘要闭包。
  // 0.10.0 起增加 frozen-0.9.0.ts（0.9.0 冻结重放快照，replay 依赖它，参与闭包）、
  // audit.ts（registry attachCoreAudit 组装进生产 compute 路径，durable 输出携带其
  // checks/warnings/sources——reviewer blocker D：必须参与闭包）与 fields.ts
  //（Core 本地一等文本字段契约，definition 的类型/适配面）。
  // 另含 lib/engine/text-fields.ts：compute 路由与 durable-run 服务都在 Core 计算
  // 前生产执行 validateInputsIncludingTextFields（改它即改 request→output 映射），
  // 故纳入 artifact 闭包（独立复审 blocker：闭包须覆盖全部生产执行模块）。
  if (modelId === "valuation-model-core") {
    return [
      `${base}/definition.ts`,
      `${base}/compute.ts`,
      `${base}/validation.ts`,
      `${base}/index.ts`,
      `${base}/frozen-0.9.0.ts`,
      `${base}/audit.ts`,
      `${base}/fields.ts`,
      "lib/engine/text-fields.ts",
    ];
  }
  return files;
}

/** 共享引擎依赖：4/5 compute 依赖 finance.ts，types.ts 是公共类型面；validate.ts 塑造
 * effective inputs（coercion/finite/min-max），改它即改 request→output 映射，故纳入闭包
 * （cross-review S1，Fable 5 终审裁决）。 */
export const SHARED_ENGINE_FILES = ["lib/engine/finance.ts", "lib/engine/types.ts", "lib/engine/validate.ts"];

function readNormalized(rel: string): string {
  return readFileSync(path.join(PORTAL_ROOT, rel), "utf8").replace(/\r\n/g, "\n");
}

/**
 * 对一组文件计算路径前缀摘要。可选 `override(rel, content)` 用于在不改动
 * 磁盘的前提下模拟“某文件被改了一个字节”，以证明 AC-02 会捕获篡改。
 */
export async function digestFiles(
  relPaths: string[],
  override?: (rel: string, content: string) => string,
): Promise<string> {
  const sorted = [...relPaths].sort();
  let blob = "";
  for (const rel of sorted) {
    let content = readNormalized(rel);
    if (override) content = override(rel, content);
    blob += rel + "\n" + content + "\n";
  }
  return "sha256:" + (await sha256Hex(blob));
}

/** 某模型的 engineArtifactDigest（活文件重算）。 */
export function digestModel(
  modelId: string,
  override?: (rel: string, content: string) => string,
): Promise<string> {
  return digestFiles(modelFiles(modelId), override);
}

/** sharedEngineDigest（活文件重算）。 */
export function digestShared(
  override?: (rel: string, content: string) => string,
): Promise<string> {
  return digestFiles(SHARED_ENGINE_FILES, override);
}
