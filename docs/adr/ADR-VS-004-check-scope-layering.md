# ADR-VS-004: source / engine / run check 分层

- 状态：Accepted
- 日期：2026-08-20
- 来源规格：`docs/architecture/valuation-skill-system-v1.md` §5.5、§22（ADR-VS-004）

## 决策

审计校验（`AuditCheck`）携带 `scope` 字段，取值 `source | engine | run`：

- `scope=source`：原附件的历史事实（如源预测资产负债表不平），通常是 warning，必须展示但不得阻断新实现。
- `scope=engine`：新实现自身不变量（如资产=负债+权益），失败必须 blocking。
- `scope=run`：当前输入触发的条件（如 WACC≤g），失败必须 blocking。

## 原因

源模型中的历史缺陷必须忠实保留（不漂白），但不能因此允许新引擎自身不平衡——源缺陷是迁移输入，不是产品接受标准。

## 后果

- 报告与 UI 必须显示 check 的 scope；隐藏失败校验视为验收失败。
- `valuation_model.xlsx` 与长鑫 V7.4 的源 BS failure 以 `source.*` check 永久可见，直到有新来源版本解决。
- 新引擎（Valuation Core）若 BS 未调平只能以 0.9.x 发布，不得标 1.0.0。
