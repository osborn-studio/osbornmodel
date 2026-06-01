# RE-Fund-AI v2 — OSStack 编排重建计划

**日期**: 2026-05-30 · **PM**: OSStack（项目经理 Agent）· **看板**: `osstack kanban board`

## 目标
用 OSStack 的角色化 Agent 流水线把房地产承销测算门户（RE-Fund-AI）以**设计先行**的方式重写一遍：
高保真 HTML 设计 → 编码实现 → 测试验证 → 系统调试 → 部署上线 GitHub。

## 角色与 Agent（OSStack 配置 · profile=mac-mini）
| 角色 | Agent | 职责 |
|---|---|---|
| design | **claude-design**（执行用 Claude 设计技能） | 产出高保真 HTML 产品设计稿 |
| coding | **claude-code** | 实现 Next.js 门户 v2 |
| test-verify | **codex-cli** | 评审、测试、验证 |

> 说明：OSStack 的 `claude-design` 适配器执行层仍为 scaffold（仅配置/探测/回退），
> 故设计阶段的真实 HTML 产出由 Claude 设计技能完成；coding/verify 用本机 claude/codex CLI。

## 生命周期（design → code → verify → deploy）
1. **设计（Claude Design → HTML）** — 产出 `design/*.html` 高保真稿：登录、门户首页、模型工作台。
   机构金融风：navy `#1f3864` / blue `#2e75b6` / 浅蓝 `#eaf2fb` / 金 `#b8860b`。
2. **编码（Claude Code）** — `portal-v2/` 重建：移植已验证引擎（finance + 3 模型 + 黄金测试），按高保真稿重写前端。
3. **测试验证（Codex CLI）** — codex 评审 + `npm test` + `npm run build`；系统调试至全绿。
4. **部署上线** — 推送 GitHub（独立仓库，排除密钥/node_modules；推送需用户授权）。

## 关键约束（延续 v1）
- 计算只在服务端执行（黑匣子）；前端不含公式源码。
- 源 Excel 真值未提供 → 确定性标量/无杠杆 MOIC/YoC 精确；IRR/瀑布为文档化偏差（遵循规格 §11）。
- 多模型可配置：新增模型只需 `lib/engine/models/<id>/` + registry 注册。

## 进度
- [x] PM 搭建：OSStack daemon + 看板 + 计划文档
- [ ] 设计：高保真 HTML（进行中）
- [ ] 编码：portal-v2
- [ ] 测试验证：codex + 测试/构建
- [ ] 部署：GitHub
