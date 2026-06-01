# RE-Fund-AI · 房地产承销测算门户

把 Excel 里的房地产承销（UW）模型变成一个**登录保护、多模型**的在线测算门户。
用户在网页填写输入与假设，后端「黑匣子」跑公式，前端展示 IRR / MOIC / 现金流 / 敏感性 / 利润瀑布。

本仓库由 **OSStack（项目经理 Agent）** 编排的角色化流水线产出：
**设计（Claude Design → HTML） → 编码（Claude Code） → 测试验证（Codex CLI） → 部署上线**。

## 目录
| 路径 | 说明 |
|---|---|
| `MSM_Model_Portal_DevSpec.md` | 开发蓝图（§5 MSM / §5B income-hold / §5C logistics-dev-core）|
| `Sample_Model_Analysis.md` · `MSM_UW_Model_Analysis.*` | 模型审计/分析件 |
| `design/` | 高保真 HTML 设计稿（`01-login` / `02-portal` / `03-workbench`）+ `DESIGN.md` |
| `docs/` | `REBUILD_PLAN.md`（OSStack 编排计划）· `VERIFY.md`（Codex 验证与修复）|
| `portal/` | v1 实现（Claude Code 直接构建）|
| `portal-v2/` | **设计先行重建**（IBM Plex + 机构金融 UI），当前主线 |

## 运行 portal-v2
```bash
cd portal-v2
cp .env.example .env.local      # 设置 APP_PASSWORD 与 AUTH_SECRET
npm install
npm run dev                     # http://localhost:3000，默认口令见 .env.local
npm test                        # 黄金回归（18 项）
npm run build && npm start      # 生产
```

## 技术
Next.js 16（App Router, Turbopack）· React 19 · Tailwind v4 · TypeScript（strict）·
自实现 XIRR · 自绘 SVG/CSS 图表（零图表依赖）· HMAC httpOnly cookie 鉴权 + middleware · Vitest。

## 黑匣子保证
`compute` 仅在服务端 route handler（`runtime="nodejs"`）执行；页面只下发模型元数据，
浏览器侧打包不含任何公式源码。

## 关于黄金校验值
源 Excel 真值（MSM / Sample Model `.xlsx`）未随交付提供，仅有分析件。
确定性标量、无杠杆 MOIC、YoC 可精确复刻；IRR / 杠杆 / 投资人 / promote 指标为**文档化偏差**，
详见 `portal-v2/README.md` 与各 `tests/*.golden.test.ts`（遵循规格 §11「以 Excel 为准并报告差异」）。

## 生命周期产物（OSStack 看板）
设计 → 编码 → 测试验证 → 部署，四张卡见 `docs/REBUILD_PLAN.md`。
