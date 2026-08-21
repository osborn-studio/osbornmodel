/**
 * WP-27：cxmt-double-band 的 ModelDefinition 适配器（工作台接入层）。
 *
 * 不重复任何公式：每次运行都从冻结的 canonical 嵌套默认值
 * （CXMT_DEFAULT_INPUTS，WP-24 characterization 黄金 fixture）取一份
 * fresh deep copy（cxCopyDefaultInputs），再把少数扁平可编辑字段投影进
 * 对应命名空间，最后调用 computeCxmtDoubleBand（WP-25 引擎，逐字节不变）。
 *
 * 投影规则：
 *  - 只读取本文件声明的扁平 key；任何未知 key / 跨模型（cross-skill）数据
 *    一律不进入引擎输入（不透传、不回落），也不会出现在生效输入回显中；
 *  - 所有投影值必须为有限数值，否则回落 canonical 默认值（fail-closed 但
 *    不崩溃——路由层 zod 已拒绝非有限值，这里是第二道防线）；
 *  - 高级数组（10 年 FCFF/收入/毛利率/税/折旧/资本开支等）保留在引擎默认值
 *    与结果回显中，不在 UI 层编辑或重算公式。
 */
import type { InputField, Inputs, ModelDefinition, OutputSpec } from "../../types";
import { computeCxmtDoubleBand } from "./compute";
import { CXMT_DEFAULT_INPUTS, cxCopyDefaultInputs } from "./defaults";
import type { CxmtResult } from "./definition";

const d = CXMT_DEFAULT_INPUTS;

/** 有限数值守卫：非有限/缺省 → 回落 canonical 默认值。 */
function fin(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** 扁平可编辑字段 → canonical 嵌套输入（fresh deep copy，未知 key 不透传）。 */
export function cxmtProjectInputs(inputs: Inputs): ReturnType<typeof cxCopyDefaultInputs> {
  const nested = cxCopyDefaultInputs();
  // 共享资本结构（身份层；折现输入路径本地，不在 shared）。
  nested.shared.netDebt = fin(inputs.shared_netDebt, d.shared.netDebt);
  nested.shared.shares = fin(inputs.shared_shares, d.shared.shares);
  nested.shared.currentPrice = fin(inputs.shared_currentPrice, d.shared.currentPrice ?? 0);
  // 周期路径（DCF_Valuation 行系）。
  nested.cycle.wacc = fin(inputs.cycle_wacc, d.cycle.wacc);
  nested.cycle.g = fin(inputs.cycle_g, d.cycle.g);
  nested.cycle.fcffScale = fin(inputs.cycle_fcffScale, d.cycle.fcffScale ?? 1);
  nested.cycle.terminalNormalizedFcff = fin(inputs.cycle_terminalNormalizedFcff, d.cycle.terminalNormalizedFcff);
  // 范式路径（Paradigm_Band 行系）：显式命名收入缩放，只作用于范式收入行系。
  nested.paradigm.wacc = fin(inputs.paradigm_wacc, d.paradigm.wacc);
  nested.paradigm.g = fin(inputs.paradigm_g, d.paradigm.g);
  const revenueScale = fin(inputs.paradigm_revenueScale, 1);
  if (revenueScale !== 1) {
    nested.paradigm.revenue = nested.paradigm.revenue.map((v) => v * revenueScale);
  }
  return nested;
}

const inputs: InputField[] = [
  // 共享资本结构（两条路径共用）
  { key: "shared_netDebt", label: "净负债", type: "number", unit: "亿元", default: d.shared.netDebt, group: "共享资本结构", help: "EV→股权价值的净负债扣减（两条路径共用）", min: -100000, max: 100000 },
  { key: "shared_shares", label: "总股本", type: "number", unit: "亿股", default: d.shared.shares, group: "共享资本结构", min: 0.0001, max: 100000 },
  { key: "shared_currentPrice", label: "现价", type: "number", unit: "元/股", default: d.shared.currentPrice ?? 0, group: "共享资本结构", min: 0, max: 1000000 },

  // 周期路径（DCF_Valuation 行系）
  { key: "cycle_wacc", label: "周期路径 WACC", type: "percent", default: d.cycle.wacc, group: "周期路径（DCF_Valuation）", help: "本路径必填折现率；路径本地，无跨路径回落", min: 0.001, max: 0.5 },
  { key: "cycle_g", label: "周期路径永续增长 g", type: "percent", default: d.cycle.g, group: "周期路径（DCF_Valuation）", min: 0, max: 0.45 },
  { key: "cycle_fcffScale", label: "周期 FCFF 缩放", type: "number", unit: "x", default: d.cycle.fcffScale ?? 1, group: "周期路径（DCF_Valuation）", help: "同时缩放显式 FCFF 序列与归一化终值 FCFF", min: 0, max: 10 },
  { key: "cycle_terminalNormalizedFcff", label: "归一化终值 FCFF", type: "number", unit: "亿元", default: d.cycle.terminalNormalizedFcff, group: "周期路径（DCF_Valuation）", min: -100000, max: 1000000 },

  // 范式路径（Paradigm_Band 行系）
  { key: "paradigm_wacc", label: "范式路径 WACC", type: "percent", default: d.paradigm.wacc, group: "范式路径（Paradigm_Band）", help: "本路径必填折现率；路径本地，无跨路径回落", min: 0.001, max: 0.5 },
  { key: "paradigm_g", label: "范式路径永续增长 g", type: "percent", default: d.paradigm.g, group: "范式路径（Paradigm_Band）", min: 0, max: 0.45 },
  { key: "paradigm_revenueScale", label: "范式收入缩放", type: "number", unit: "x", default: 1, group: "范式路径（Paradigm_Band）", help: "显式命名的范式收入行系整体缩放；不作用于周期路径", min: 0, max: 10 },
];

const outputs: OutputSpec[] = [
  { key: "cyclePerShare", label: "周期路径每股价值", format: "currency", emphasis: true },
  { key: "paradigmPerShare", label: "范式路径每股价值", format: "currency", emphasis: true },
  { key: "bandLower", label: "区间下限（ordered-envelope-v1）", format: "currency", emphasis: true },
  { key: "bandUpper", label: "区间上限（ordered-envelope-v1）", format: "currency", emphasis: true },
  { key: "cycleEnterpriseValue", label: "周期路径 EV", format: "currency" },
  { key: "cycleEquityValue", label: "周期路径股权价值", format: "currency" },
  { key: "paradigmEnterpriseValue", label: "范式路径 EV", format: "currency" },
  { key: "paradigmEquityValue", label: "范式路径股权价值", format: "currency" },
  { key: "cycleTerminalShareOfEv", label: "周期路径终值占 EV", format: "pct" },
  { key: "paradigmTerminalShareOfEv", label: "范式路径终值占 EV", format: "pct" },
];

/** 工作台 compute：投影 → 引擎主入口（公式只在引擎，适配器零重算）。 */
export function computeCxmtWorkbench(inputs: Inputs): CxmtResult {
  return computeCxmtDoubleBand(cxmtProjectInputs(inputs));
}

export const cxmtDoubleBand: ModelDefinition = {
  id: "cxmt-double-band",
  name: "长鑫存储 双区间估值（CXMT V7.4）",
  currency: "CNY",
  description:
    "cxmt-double-band 双路径 DCF：周期路径（DCF_Valuation 显式 FCFF + Gordon 终值）与范式路径（Paradigm_Band 收入驱动自建 FCFF + 终值毛利率调整 + 少数股东扣减）严格独立，各自持有路径本地 WACC/g；汇总层只做 ordered-envelope-v1 排序包络，禁止隐藏加权平均。金额单位：亿元（CNY），每股价值：元/股。",
  inputs,
  outputs,
  compute: computeCxmtWorkbench,
};
