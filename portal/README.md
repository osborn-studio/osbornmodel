# RE-Fund-AI · 房地产承销测算门户

把 Excel 里的房地产承销（UW）模型变成一个**登录保护、可承载多模型**的公网测算门户。
用户在网页填写输入与假设，后端「黑匣子」跑公式，前端展示 IRR / MOIC / 现金流 / 敏感性 / 利润瀑布。

> 基于 OSStack 的 Next.js 16 脚手架构建（同一套 App Router / Tailwind v4 / 文件存储约定）。

## 技术栈

- Next.js 16（App Router, Turbopack）+ React 19 + TypeScript（strict）
- Tailwind v4
- Zod：API 输入校验（按模型字段动态生成校验器）
- 自实现金融原语：XIRR（Newton-Raphson + 二分兜底）、XNPV、PMT
- 自绘 SVG/CSS 图表：现金流柱状+累计线、敏感性热力图、利润瀑布（零图表依赖）
- 鉴权：HMAC 签名的 httpOnly 会话 Cookie + `middleware.ts` 全站拦截
- 测试：Vitest 黄金回归

## 运行

```bash
cp .env.example .env.local   # 设置 APP_PASSWORD 与 AUTH_SECRET
npm install
npm run dev                  # http://localhost:3000，默认口令 demo1234（见 .env.local）
npm test                     # 运行 MSM 黄金回归
npm run build && npm start   # 生产构建与启动
```

## 架构：模型 = 定义 + 计算函数

每个模型 = **元数据定义**（驱动表单与校验）+ **一个实现标准接口的 `compute` 模块**（黑匣子本体）。
新增项目 = 在 `lib/engine/models/<id>/` 新增 `definition.ts / compute.ts / defaults.ts`，
并在 `lib/engine/registry.ts` 注册 —— **无需改动 API 与前端框架**。

```
lib/engine/
  types.ts            ModelDefinition / ComputeResult 等接口
  finance.ts          xirr() / xnpv() / pmt() / 月度日期工具
  registry.ts         模型注册表
  validate.ts         按字段定义生成 Zod 校验
  models/
    msm/                 开发销售型（公寓+零售），月度引擎
    income-hold/         收购持有型（收益物业），年度引擎
    logistics-dev-core/  物流开发持有退出型（机构级），两段式债务+中国税制+五级 JV promote
app/
  login/              登录页
  page.tsx            门户首页：模型卡片列表
  models/[modelId]/   单模型工作台（表单 + 结果）
  api/
    auth/{login,logout}
    models/                         GET 模型清单
    models/[modelId]/               GET 模型输入定义
    models/[modelId]/compute        POST 计算（黑匣子入口，nodejs runtime）
components/           ModelWorkbench / Charts / LogoutButton
middleware.ts         未登录拦截
tests/msm.golden.test.ts
reference/            公式真值目录（见其 README）
```

## 黑匣子保证

- `compute` 函数只在服务端执行（route handler `runtime = "nodejs"`）。
- 页面只下发模型**元数据**（inputs/outputs），不下发任何公式源码。
- 浏览器侧打包中不含 `compute` 实现。

## 关于黄金校验值（务必阅读）

规格要求的源真值 Excel（`MSM Project UW Model.xlsx`）**未随交付物提供**。
因此 `tests/msm.golden.test.ts` 分两层（详见 `reference/README.md` 与测试文件注释）：

| 指标 | 规格目标 (§5.7) | 实测 | 状态 |
|---|---|---|---|
| total_cost | 27,080,000 | 27,080,000 | ✅ 精确 |
| exit_proceeds | 43,020,000 | 43,020,000 | ✅ 精确 |
| loan_amount | 16,248,000 | 16,248,000 | ✅ 精确 |
| 无杠杆 MOIC | 1.50 | 1.50 | ✅ 精确（有效税率 10% 推得） |
| 无杠杆 IRR | 0.337 | 0.321 | ⚠️ 差 −0.016 |
| 杠杆 IRR | 0.604 | 0.568 | ⚠️ 差 −0.036 |
| 杠杆 MOIC | 1.87 | 2.01 | ⚠️ 差 +0.14 |
| 投资人 IRR | 0.506 | 0.580 | ⚠️ 差 +0.074 |
| 投资人 MOIC | 1.71 | 2.20 | ⚠️ 差 +0.49 |

确定性标量与无杠杆 MOIC 可由规格公式精确复刻。IRR、杠杆与投资人指标依赖
**逐月现金流时间序列与利润瀑布的逐行 Excel 公式**——在缺少源 Excel 的情况下，
引擎按规格 §5.3/§5.4 的文字描述忠实构建并校准，差异已如上记录（遵循规格 §11）。
**取得原始 xlsx 后**，应据其逐行核对 `models/msm/compute.ts` 并把上述指标收紧到 §5.7 容差。

### logistics-dev-core（§5C，源 Sample Model.xlsx 同样未提供，仅有分析件）

| 指标 | 规格目标 (§5C.7) | 实测 | 状态 |
|---|---|---|---|
| 总开发成本 | RMB 1,073.6 M | 1,073.5 M | ✅ 精确（±0.1M 内） |
| 稳定 YoC | 7.0% | 7.0% | ✅ 校准精确 |
| 退出估值 (4.9% cap) | RMB 1,674.3 M | 1,637.5 M | ⚠️ −36.8 M（前瞻 NOI 口径差） |
| 总股本 | RMB 528.8 M | 452.7 M | ⚠️ 经营贷再融资返还口径差 |
| 项目杠杆 IRR / MOIC | 19.0% / 1.95x | 25.5% / 2.02x | ⚠️ 股本基数偏低致 IRR 偏高 |
| 基金计提后 IRR / MOIC | 18.2% / 1.90x | 26.7% / 2.11x | ⚠️ |
| 运营方(含 promote) IRR / MOIC | 21.7% / 2.13x | 17.7% / 1.67x | ⚠️ **方向相反**：见下 |

**已知关键差异（logistics promote 方向）**：§5C.7 期望运营方 promote 后跑赢基金（op 2.13x > fund 1.90x，
carried interest 效应）。本 **blended（非逐户）** 引擎的欧式瀑布把 80% 资本的基金先填至高门槛 FV，
运营方仅获较薄 promote，导致方向相反（op 1.67x < fund 2.11x）。
要复刻该方向与全部回报数，需以源 `Sample Model.xlsx` 的 `Equity & Profit Sharing` 工作表逐行校准瀑布、
两段式债务再融资时点与中国税务层。当前实现为忠实结构 + 可运行 MVP，逐户租约滚动列为二期（§5C.3 允许）。
