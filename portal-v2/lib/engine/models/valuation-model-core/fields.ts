import type { FieldType, InputField } from "../../types";
import { isTextFieldType } from "../../text-fields";

/**
 * WP-23（0.10.0 第三轮修复）：Core 本地一等文本字段类型契约。
 *
 * `textarea` / `text-series` 是 valuation-model-core 0.10.0 的 Core 专属输入字段
 * 类型（自由多行文本 / 数值序列文本）。它们**只**定义在本 Core 本地契约中，
 * 不进入共享 lib/engine/types.ts 的 FieldType（共享引擎源与 sharedEngineDigest
 * 保持 d0ce623 字节不变，legacy 引擎/发布不受 Core 需求影响）。
 *
 * 运行时判别：字段对象的 `type` 属性就是字符串值本身（"textarea" /
 * "text-series"），共享 UI / 校验边界用 {@link isCoreTextField} 做本地运行时
 * 判别即可，无需共享类型面感知 Core 的类型（本地联合 + 适配器，而非全局
 * release-shaping 改动）。
 */

/** Core 本地字段类型：共享 FieldType ∪ Core 专属文本类型。 */
export type CoreFieldType = FieldType | "textarea" | "text-series";

/** Core 本地输入字段契约（InputField 的 type 放宽为 CoreFieldType，其余逐字段同形）。 */
export interface CoreInputField extends Omit<InputField, "type"> {
  type: CoreFieldType;
}

/** 运行时判别：该字段是否 Core（或同形）一等文本字段。与共享 FieldType 无耦合。 */
export const isCoreTextField = isTextFieldType;

/**
 * Core 本地字段 → 共享 InputField 的安全适配（运行时恒等投影，仅类型面收窄）。
 * 字段对象的运行时值（含 type: "text-series"）原样传递；共享消费方
 * （renderer / zod 边界）经 isCoreTextField 判别处理文本字段。
 */
export function toSharedInputFields(fields: CoreInputField[]): InputField[] {
  return fields as InputField[];
}
