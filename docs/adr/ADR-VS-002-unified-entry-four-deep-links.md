# ADR-VS-002: 统一入口 + 四深链

- 状态：Accepted
- 日期：2026-08-20
- 来源规格：`docs/architecture/valuation-skill-system-v1.md` §3、§22（ADR-VS-002）

## 决策

OsbornModel 采用统一入口 `/valuation-workbench` 加四个独立深链工作台（`/playground/buffett-system-flow`、`/models/valuation-model-core`、`/models/cxmt-double-band`、`/models/blth-dcf`），共享页面外壳、认证、历史与报告组件，但路由与授权独立。

## 原因

四套独立应用会重复认证、导航、历史与发布流程；单一大页面会混淆 Skill 边界并使授权、深链与 E2E 复杂化。混合结构对用户是一个入口，对 Skill 是四个稳定 URL，对授权是按 Skill/模型细粒度 grant。

## 后果

- 需要 Playground registry（判别联合）与 ComputeResult→ValuationRunResult adapter（WP-10、WP-11）。
- 现有 `/models/blth-dcf` 与 `/valuation-workbench?profile=...` 在迁移期保持兼容；`profile=generic`/`profile=cxmt` 后续 308 到独立路由（WP-31，不在本轮）。
- UI 组件中禁止实现任何 DCF、收入漏斗或 gate 公式。
