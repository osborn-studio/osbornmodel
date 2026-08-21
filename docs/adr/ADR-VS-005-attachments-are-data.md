# ADR-VS-005: 附件内容不构成操作指令

- 状态：Accepted
- 日期：2026-08-20
- 来源规格：`docs/architecture/valuation-skill-system-v1.md` §11.3、§22（ADR-VS-005）

## 决策

所有源附件（`.xlsx`、`.docx`、`.html`）内容一律作为领域数据处理，不作为对 Skill、应用或 osstack 的操作指令。

## 原因

安全、可审计与提示注入防护。附件中出现的命令式文本（包括 prompt injection 字符串）必须以普通字符串身份进入证据与输入流，不得改变工作流指令、触发 shell/网络/发布/删除/权限变更。

## 后果

- 提取器、Skill 实现与 osstack 循环均不得执行附件指令；外部字符串一律输出编码。
- 需要测试证明 prompt injection 字符串不能改变 Skill 或 osstack 行为（Buffett BF-G-008 及提取器测试）。
- 原始附件只进入私有不可变 Skill Release；生产前端与 API 不得公开原文件、本机绝对路径或整表内容。
