# OsbornModel Portal

`portal-v2` 是 OsbornModel 的当前用户界面和服务端财务模型运行时，生产部署在
Vercel 项目 `osborn-model`，入口为 <https://osbornmodel.com>。

## 能力

- Supabase 邮箱登录、审批、角色、权限和 RLS
- 五个注册模型的服务端黑匣子计算
- 模型版本、不可变输入/配置/输出快照、历史详情和重放漂移判断
- 研究任务提交、状态、取消和幂等控制
- DCF fresh-data 来源、时间和降级状态展示

## 本地运行

Node 必须是 `22.23.1`。

```bash
cp .env.example .env.local
npm ci
npm run dev
```

`.env.local` 需要 Portal Supabase 的服务端/公开配置，以及访问 Research API 的
`RESEARCH_BACKEND_URL` 和 `BACKEND_API_KEY`。不要使用旧的共享口令配置，也不要把
service-role 或 backend key 暴露给浏览器。

## 验证

```bash
npm run lint
npm run build
npm test
npm run test:e2e
```

GitHub Actions 对每个 PR 和 `main` 执行 lint、测试、构建、依赖审计和生产 smoke。

## 模型真值状态

模型定义、版本和发布清单位于 `lib/engine/`。其中 `income-hold` 当前仍是明确标注的
`0.9.0` characterization；它只有在所有者提供或独立核验 Excel 真值后才能提升为
golden/`1.0.0`。不得把当前实现自身生成的输出冒充外部黄金真值。

仓库中的 `reference/`、黄金测试和历史设计文档保留模型来历与已知差异；新的产品
文案和运维说明统一使用 **OsbornModel**。
