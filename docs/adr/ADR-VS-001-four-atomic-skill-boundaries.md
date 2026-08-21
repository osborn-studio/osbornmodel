# ADR-VS-001: 四原子 Skill 边界

- 状态：Accepted
- 日期：2026-08-20
- 来源规格：`docs/architecture/valuation-skill-system-v1.md` §22（ADR-VS-001）

## 决策

Buffett Flow（`investment.buffett-system-flow`）、Valuation Core（`equity.valuation-model-core`）、CXMT 双区间（`equity.cxmt-double-band`）、BLTH DCF（`equity.blth-dcf`）作为四个独立版本化的原子 Skill 实现，各自拥有独立的输入 schema、默认值、测试与 release digest。组合入口 `equity.auditable-valuation-workbench` 只做路由、解释与聚合，不包含任何估值公式。

## 原因

四类资产的输入/输出形态、确定性要求、领域公式与失败模式不同。Buffett Flow 的输出是研究状态与闸门判断；三个数值模型输出估值 envelope。合并成一个带 profile 参数的大模型会造成币种、股数、口径、年份、WACC 与终值的交叉污染。

## 后果

- 现有 `lib/engine/registry.ts` 继续只注册确定性数值模型；新增 `lib/playground/registry.ts` 以 workflow/model 判别联合聚合（WP-10）。
- Buffett Flow 不得伪装为带 `cashflow` 的 `ModelDefinition`；三个公司模型之间不得共享公司默认值或收入驱动。
- 共享代码只允许纯财务数学函数（FCFF、折现因子、Gordon 终值、EV→Equity 桥、敏感性矩阵、有限数工具）。

## 验收基线（WP-00 冻结）

Skill IDs、路由、授权迁移与 source warning 规则按规格 §0.2、§3.1、§11.1、§22 执行，无未决冲突。
