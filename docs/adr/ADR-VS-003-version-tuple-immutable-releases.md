# ADR-VS-003: 版本元组与不可变 release

- 状态：Accepted
- 日期：2026-08-20
- 来源规格：`docs/architecture/valuation-skill-system-v1.md` §5.1、§22（ADR-VS-003）

## 决策

每次持久化运行保存 `VersionTuple`（skillVersion、engineVersion、inputSchemaVersion、outputSchemaVersion、可选 sourceModelVersion、releaseDigest），而不是单一 `version` 字符串。OsbornModel 的 `releases.json` 仍是运行引擎版本的单一来源；Catalog Skill 版本通过显式映射对齐，不覆盖已发布的不可变版本。

## 原因

单一 `version` 无法解释跨仓（Catalog Skill / OsbornModel engine / 源模型）发布节奏差异；replay 与审计需要精确到 skill、engine、schema、source 与 manifest digest 的复现依据。

## 后果

- durable run schema 采用 additive migration（WP-12 / migration 0010）：新增 `skill_id`、`runtime_kind`、`parent_run_id`、`context`、`version_tuple` 等可空/默认值列，不改动既有列与既有 RPC 的参数兼容性。
- **迁移边界约束**：migration 0010 若替换 `record_model_run`，新函数签名必须保留 `p_expected_version`（compare-and-set 守卫），因为生产 Supabase store 仍按 0008 签名发送该参数；需有契约测试比较 store 调用参数与 SQL 签名。
- 任一运行缺失必需版本时 provenance 状态为 `incomplete`/`partial`，不得声称完全可复现。
