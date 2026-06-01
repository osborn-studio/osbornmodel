# 开发规格说明书 — 房地产 UW 模型在线测算门户

> **用途**：本文件是给 Claude Code 的开发蓝图。直接粘贴进 Claude Code，即可按阶段开始搭建。
> **一句话目标**：把 Excel 里的房地产承销（Underwriting）模型变成一个**登录保护的公网网站**——用户在网页填写输入与变量，后端"黑匣子"跑公式，前端展示 IRR / MOIC / 现金流 / 敏感性 / 利润瀑布等结果；并且架构上支持**承载多个模型/项目**。

---

## 0. 重要概念澄清（务必先读）

这**不是线性规划（LP）模型**。LP 是一种最优化方法（在约束下求目标函数极值）。本系统是一个**确定性计算引擎（deterministic calculation engine）**：

```
输出 = f(输入, 假设)
```

`f` 是一条固定的公式链（成本 → 现金流 → XIRR → 利润瀑布），没有"求最优"的环节。因此：

- **不需要** LP 求解器 / 优化库。
- 需要的是：把 Excel 公式准确移植为代码 + 一个 XIRR 实现 + 一个瀑布分配实现。
- （二期可选）若将来要回答"什么 LTV / 户型配比 / 定价能让投资人 IRR 最大且满足约束"，那时才引入最优化层，叠加在本计算引擎之上。

**源真值（Source of Truth）**：原始 Excel `MSM Project UW Model.xlsx` 必须放入仓库 `/reference/` 目录，作为公式核对与回归测试的黄金标准。

---

## 1. 系统选型（已确认）

| 维度 | 决策 |
|---|---|
| 架构 | 后端"黑匣子" API：输入发往服务器计算，公式逻辑藏在后端 |
| 访问控制 | 登录 / 密码保护（上公网但需鉴权） |
| 范围 | 可配置的**多模型引擎**（门户式，可承载多个项目/模型） |
| 技术栈 | **Next.js 全栈**（App Router + TypeScript），部署 Vercel |

---

## 2. 技术栈与依赖

- **框架**：Next.js 14+（App Router）、TypeScript（strict）
- **样式**：Tailwind CSS + shadcn/ui（组件库）
- **图表**：Recharts（现金流折线/柱状、瀑布、敏感性热力图用自定义表格或 Recharts）
- **鉴权**：NextAuth.js（Credentials Provider；起步阶段可用单一共享密码 + 环境变量，详见 §8）
- **校验**：Zod（输入与 API payload 校验）
- **金融计算**：自实现 XIRR（Newton-Raphson + 二分兜底），不引第三方黑盒，便于核对
- **状态/表单**：React Hook Form + Zod resolver
- **（二期可选）持久化**：Postgres + Prisma（保存测算场景、用户）；一期可不接数据库
- **测试**：Vitest（计算引擎单元测试 + 黄金回归测试）

---

## 3. 目录结构

```
re-uw-portal/
├─ reference/
│  └─ MSM_Project_UW_Model.xlsx        # 黄金标准，勿改
├─ src/
│  ├─ app/
│  │  ├─ (auth)/login/page.tsx          # 登录页
│  │  ├─ (app)/page.tsx                 # 门户首页：模型列表
│  │  ├─ (app)/models/[modelId]/page.tsx# 单模型：输入表单 + 结果
│  │  ├─ api/auth/[...nextauth]/route.ts
│  │  ├─ api/models/route.ts            # GET 模型清单
│  │  └─ api/models/[modelId]/
│  │     ├─ route.ts                    # GET 模型输入定义
│  │     └─ compute/route.ts            # POST 计算（黑匣子入口）
│  ├─ lib/
│  │  ├─ engine/
│  │  │  ├─ types.ts                    # ModelDefinition / 计算接口
│  │  │  ├─ finance.ts                  # xirr(), npv(), 月度工具
│  │  │  ├─ registry.ts                 # 模型注册表
│  │  │  └─ models/
│  │  │     └─ msm/
│  │  │        ├─ definition.ts         # 输入字段元数据（驱动表单）
│  │  │        ├─ compute.ts            # 计算实现（核心黑匣子）
│  │  │        └─ defaults.ts           # 默认假设值
│  │  └─ auth.ts
│  ├─ components/                       # KPI 卡、现金流表、敏感性热力图、瀑布图
│  └─ middleware.ts                     # 未登录拦截
├─ tests/
│  └─ msm.golden.test.ts               # 用 Excel 输出做回归断言
├─ .env.local.example
└─ README.md
```

---

## 4. 核心抽象：模型即"定义 + 计算函数"

复杂财务模型无法纯靠 JSON 配置表达公式，因此每个模型 = **元数据定义（驱动 UI 与校验）** + **一个实现标准接口的计算模块（黑匣子本体）**。新增项目=新增一个 `models/<id>/` 目录并在 registry 注册即可。

```ts
// lib/engine/types.ts
export type FieldType = "number" | "percent" | "currency" | "date" | "integer";

export interface InputField {
  key: string;
  label: string;          // 中文/英文
  type: FieldType;
  unit?: string;          // "m²" | "AUD" | "%"
  default: number | string;
  min?: number; max?: number; step?: number;
  group: string;          // 分组：General / Cost / Timing / Sale & Exit / Capital / Tax
  help?: string;          // 提示文案
}

export interface OutputSpec { key: string; label: string; format: "pct" | "x" | "currency" | "number"; }

export interface ModelDefinition {
  id: string;
  name: string;
  currency: string;       // "AUD"
  description: string;
  inputs: InputField[];
  outputs: OutputSpec[];
  compute: (inputs: Record<string, number | string>) => ComputeResult;
}

export interface ComputeResult {
  outputs: Record<string, number>;        // IRR、MOIC 等标量
  cashflow: { date: string; label?: string; [series: string]: number | string }[];
  sensitivity: SensitivityGrid[];         // 一个或多个二维网格
  waterfall: WaterfallTier[];             // 各 tier 分配
  warnings?: string[];                     // 例如 GST 未计提的提醒
}

export interface SensitivityGrid {
  title: string; rowLabel: string; colLabel: string;
  rows: number[]; cols: number[]; values: number[][]; metric: "irr" | "moic";
}
export interface WaterfallTier { tier: string; hurdle: number; promote: number; toInvestor: number; toDeveloper: number; }
```

```ts
// lib/engine/registry.ts
import { msm } from "./models/msm/definition";
export const MODELS = { [msm.id]: msm } as const;
export const listModels = () => Object.values(MODELS).map(({ compute, ...meta }) => meta);
```

---

## 5. 计算引擎规格 —— MSM 模型（第一个种子模型）

> 实现 `lib/engine/models/msm/compute.ts`。所有数字以 Excel 为准；下面给出输入清单、公式链与**黄金校验值**。实现完务必让 `tests/msm.golden.test.ts` 通过。

### 5.1 输入字段（分组）

**General（产品/地块）**
- 地块面积 land_area = 488.5 m²
- GFA gfa = 1914 m²（地上 1114 / 地下 800）
- 可售公寓面积 condo_area = 960 m²
- 零售面积 retail_area = 154 m²

**Cost（成本）**
- 土地价 land_cost = 15,596,330 AUD
- 土地定金比例 land_deposit_pct = 10%（场景另有 5%）
- 收购佣金 acq_commission = 2%（× 土地价）
- 印花/契税 stamp_duty = 7%（× 土地价）
- 建安硬成本 hard_cost = 7,800,000
- 建安软成本 soft_cost = 600,000
- 施工利润率 construction_profit = 15%（×（硬+软））
- 开发管理费 dm_fee = 5%（×（硬+软））

**Timing（时间，月度）**
- 分析起始 analysis_start = 2026-04-15
- 土地定金日 = 2026-04-15
- 土地结算日 = 2026-07-15（定金后 3 个月）
- 开工日 construction_start = 2026-09-01
- 施工期 construction_months = 18
- 完工日 = 2028-02-29
- 退出完成日 = 2028-06-28

**Sale & Exit（销售/退出）**
- 公寓单价 condo_price_psm = 40,000 AUD/m²
- 公寓套数 condo_units = 6（均 160 m²，单套 6,400,000）
- 每月去化套数 condo_sales_per_month = 2
- 零售单价 retail_price_psm = 30,000 AUD/m²（单元 4,620,000）
- 零售套数 retail_units = 1
- 销售佣金 sales_commission = 2%
- GST gst = 10%（**见 §5.6 警示：原模型未计提，做成可开关**）

**Capital（资本结构）**
- 贷款 LTC loan_ltc = 60%（注意：基数是"土地+建安"总成本，非仅建安）
- 贷款利率 interest_rate = 9.5%
- 贷款手续费 facility_fee = 2%
- 投资人股本 investor_equity = 7,200,000（开发商=总股本−投资人）

**Tax / Distribution（税与分配）**
- 经营所得税 CIT = 30%
- 预提税 withholding_tax = 10%
- 交易税 trading_tax = 7%
- 经贸易分配比例 distributed_via_trading = 90%
- 境内留存比例 retained_onshore = 10%

**Promote（晋级/激励，瀑布用）**
- IRR 门槛 hurdles = [10%, 20%, 30%, 50%, 100%]
- 激励费 promotes = [0%, 15%, 20%, 25%, 30%]

### 5.2 派生量

```
land_acq_total = land_cost * (1 + acq_commission + stamp_duty)   // ≈ 17,000,000（原模型取整到 1700万）
construction_base = hard_cost + soft_cost                         // 8,400,000
total_construction = construction_base * (1 + construction_profit + dm_fee)  // 10,080,000
total_cost = land_acq_total + total_construction                  // 27,080,000
exit_proceeds = condo_units*condo_price_psm*160 + retail_units*retail_price_psm*154  // 43,020,000
loan_amount = total_cost * loan_ltc                               // 16,248,000
total_equity_levered = total_cost + financing_costs - loan_amount // ≈ 12,988,429（财务费=手续费+利息）
```

### 5.3 月度现金流引擎

按月生成时间轴（analysis_start 起，至退出完成日）。每月填入：

1. **土地**：定金（定金日，= land_acq_total 中的定金部分）、尾款（结算日）、佣金、契税。
2. **建安**：`-(total_construction)` 在施工期内按月摊（线性）。施工利润、DM 费按同样口径计入。
3. **销售收入**：自完工起，每月 `condo_sales_per_month` 套 × 单价，直至售罄；零售于其去化月一次性计入。
4. **销售佣金**：`- sales_commission × 当期销售收入`。
5. **（GST 见 §5.6）**

**无杠杆项目现金流（CF_u）** = 上述各项逐期求和。
**税后无杠杆 CF** = CF_u 经税务层：
- 90% 经贸易分配 → 交易税 7%
- 10% 境内留存 → CIT 30% + 预提税 10%

**无杠杆 IRR** = `XIRR(税后无杠杆CF, 日期)`。
**无杠杆 MOIC** = 总流入 / 峰值投入。

**债务层**：贷款按 60% 分期提款；手续费 2%（提款时）；利息 9.5%（按期计提）；销售回款时还本。
**杠杆项目 CF** = CF_u + 债务现金流；再过同样税务层得税后杠杆 CF。
**杠杆 IRR** = `XIRR(税后杠杆CF, 日期)`。

### 5.4 利润瀑布（欧式 European）

返还资本 + 优先收益优先；随后按 5 个 IRR 门槛逐级给运营方 promote：

- 每个 tier：对投资人现金按 hurdle 利率计提"应计收益"（accrued），分配至达到该 IRR；超额部分按 promote 比例分给运营方（开发商），其余归投资人。
- 现金在某 tier 用尽即停（本基准在 Tier 4 用尽，Tier 5 不触发）。
- 输出每个 tier 的 `toInvestor / toDeveloper`，以及投资人/开发商最终 IRR 与 MOIC。

实现细节以 Excel `Equity & Profit Sharing` 工作表逐行公式为准（仓库 reference 文件）。

### 5.5 敏感性网格（至少两张）

1. **杠杆 IRR**：行=建安硬成本 [7.02M,7.41M,7.80M,8.19M,8.58M]，列=公寓单价 [36k…48k]。
2. **杠杆 IRR**：行=利率 [9%…11%]，列=LTV [40%…60%]。
   （MOIC 版同理，可选）

每格 = 用该参数覆盖默认输入后重跑 `compute` 取对应指标。

### 5.6 ⚠️ 与原模型一致性 / 已知问题（来自模型审计）

实现时请把以下做成**显式可见**，而非默默照抄：

- **GST 未计提**：原 Cashflow 的"Sales Tax"行为空，尽管有 10% GST 输入。请：(a) 默认复刻原模型（GST=0 流入），但 (b) 提供 `applyGST` 开关，开启后按销售额（或差额法）计提，并在 `warnings` 中提示口径需财税顾问确认。
- **未按延期重排**：原始情景未按调规推迟 2 个月重排现金流，回报偏乐观。可加一个 `delay_months` 输入（默认 0）。
- **贷款基数**：LTC 是对"土地+建安"总成本，非仅建安——表单 help 文案要写清。
- **Tier 5 #NUM!**：XIRR 在空现金流上报错，代码里用 try/catch 兜底返回 null。

### 5.7 黄金校验值（回归测试断言，默认输入下）

| 指标 | 目标值 | 容差 |
|---|---|---|
| total_cost | 27,080,000 | ±1 |
| exit_proceeds | 43,020,000 | ±1 |
| loan_amount | 16,248,000 | ±1 |
| 无杠杆 IRR | 0.337 | ±0.005 |
| 无杠杆 MOIC | 1.50 | ±0.01 |
| 杠杆 IRR | 0.604 | ±0.005 |
| 杠杆 MOIC | 1.87 | ±0.01 |
| 投资人(后 promote) IRR | 0.506 | ±0.005 |
| 投资人 MOIC | 1.71 | ±0.01 |

---

## 5B. 计算引擎规格 —— 收购持有型（收益型物业）模型模板

> 第二个模型 `income-hold`。与 MSM 共用同一套"表单 + 黑匣子 API + 结果展示"框架，只是自己一个 `compute` 模块。适用场景：**新项目来了，输入收购价、面积、租金、持有期等参数 → 算出回报率**。

### 5B.1 模型档案

- id: `income-hold`
- name: 收购持有型（Income & Hold）
- 类型：买入 + 持有出租 + 退出，输出租金回报与持有期 IRR。

### 5B.2 输入字段（分组）

**General（物业）**
- 可租面积 leasable_area（m²）
- 收购价 acquisition_price（总价，或单价 × 面积）

**Income（租金，按年口径）**
- 月租金单价 rent_psm_month（元/m²/月）→ 年租金 = rent_psm_month × 12 × leasable_area
- 出租率 occupancy（%，默认 95%）
- 年租金增长 rent_growth（%，默认 3%）

**OpEx（运营成本）**
- 运营成本率 opex_ratio（占有效租金收入 %）或按 m² 计
- 物业税 property_tax、土地税 land_tax、物管费 pm_fee（可分项，或并入 opex_ratio）

**Acquisition Costs（收购费用）**
- 印花/契税 stamp_duty（%）、收购佣金 acq_commission（%）、法务等其他 other_acq（金额）

**Holding & Timing**
- 持有期 hold_years（年，默认 5）
- 起始日 start_date

**Financing（融资）**
- LTV loan_ltv（%）、利率 interest_rate（%）、贷款年限、手续费 facility_fee（%）
- 还款方式 amortization：`interest_only`（先息后本）| `amortizing`（等额本息）

**Exit（退出，两种可选）**
- 退出方式 exit_method：`cap_rate` | `fixed_price`
  - 若 `cap_rate`：退出资本化率 exit_cap_rate（%）→ 退出价 = 退出年 NOI ÷ exit_cap_rate
  - 若 `fixed_price`：退出售价 exit_price（总价）或年升值率 price_growth（%）
- 退出费用 selling_costs（%，佣金+税）

**Tax（税）**
- 经营所得税 CIT（%）、预提税 withholding_tax（%）、资本利得相关（可选）

### 5B.3 公式链

```
有效租金收入(年t) = rent_psm_month*12*leasable_area * occupancy * (1+rent_growth)^(t-1)
NOI(年t)         = 有效租金收入 - 运营成本(opex_ratio×收入 + property_tax + land_tax + pm_fee)
入手收益率(going-in yield) = NOI(年1) / acquisition_price
净收益率          = NOI(年1) / (acquisition_price × (1+stamp_duty+acq_commission) + other_acq)

acq_total        = acquisition_price*(1+stamp_duty+acq_commission) + other_acq
loan_amount      = acquisition_price * loan_ltv
equity_0         = acq_total - loan_amount
债务服务(年t)     = interest_only: loan_amount*interest_rate
                  amortizing:    等额本息年供（标准 PMT）
税前现金流(年t)   = NOI(年t) - 债务服务(年t)
现金回报率(CoC)   = 税前现金流(年1) / equity_0

// 退出（hold_years 年末）
NOI_exit         = NOI(年 hold_years + 1 的预测)   // 通常用下一年 NOI 估值
exit_value       = exit_method=cap_rate ? NOI_exit/exit_cap_rate
                                        : (exit_price 或 acquisition_price*(1+price_growth)^hold_years)
退出净额          = exit_value*(1-selling_costs) - 贷款余额
```

现金流序列（无杠杆）：`-acq_total`（第0年）, NOI(逐年), 末年 + exit_value*(1-selling_costs)。
现金流序列（杠杆，投资人口径）：`-equity_0`, 税后税前现金流(逐年), 末年 + 退出净额。
税务层：按 CIT / 预提税对净收益与退出收益计提（与 MSM 同思路，按口径配置）。

### 5B.4 产出（outputs）

| key | 含义 |
|---|---|
| noi_y1 | 第1年 NOI |
| going_in_yield | 入手毛收益率 NOI/收购价 |
| net_yield | 净收益率（含收购费） |
| cash_on_cash | 首年现金回报率 |
| exit_value | 退出估值 |
| unlevered_irr | 无杠杆持有期 IRR |
| levered_irr | 杠杆持有期 IRR |
| equity_multiple | 股本倍数 MOIC |

### 5B.5 敏感性网格（建议两张）

1. **杠杆 IRR**：行=退出 cap rate，列=月租金单价。
2. **杠杆 IRR**：行=LTV，列=利率。

### 5B.6 实现要点

- `exit_method` 用判别联合类型，表单根据选择动态显隐 `exit_cap_rate` / `exit_price` / `price_growth`。
- 同样把租金增长、出租率等做成可调，敏感性网格复用 `compute` 重跑。
- 年度口径即可（开发销售型 MSM 用月度，收益型用年度），两套 `compute` 各自实现，互不影响——这正是"多模型"价值所在。

### 5B.7 注册

```ts
// lib/engine/registry.ts
import { msm } from "./models/msm/definition";
import { incomeHold } from "./models/income-hold/definition";
export const MODELS = { [msm.id]: msm, [incomeHold.id]: incomeHold } as const;
```

> 新增任何后续项目 = 复制 `models/income-hold/` 或 `models/msm/` 为模板，改参数与公式，注册即可。无需改 API 与前端框架。

---

## 5C. 计算引擎规格 —— 物流"开发持有退出"型（Develop-to-Core）模型模板

> 第三个模型 `logistics-dev-core`，对应 `Sample Model.xlsx`（机构级中国物流仓储模型）。它是 §5B 收购持有型的**机构加强版**：建设 → 逐户招租 → 稳定 → 按 cap rate 退出，JV + promote。币种 RMB。
> **源真值**：把 `Sample Model.xlsx` 放入 `/reference/`，公式以它为准。

### 5C.1 模型档案

- id: `logistics-dev-core`
- name: 物流开发持有退出型（Logistics Develop-to-Core）
- 类型：开发 + 招租稳定 + 资本化率退出；JV（基金 80% / 运营方 20%）+ 五级 promote。
- 与 `income-hold` 的差异（新增能力）：**逐户租约滚动、两段式债务（施工贷→经营贷再融资）、完整中国税制、开发期现金陷阱、AM/DM 费、按 cap rate 退出**。

### 5C.2 输入字段（分组）

**General（物业）**
- 土地面积 land_mu（亩）、land_sqm（m²）
- GFA gfa、仓库面积 warehouse_area、办公/辅楼 office_area、不可租(雨棚/坡道) unleasable_area
- 可租面积 gla

**Cost（成本）**
- 土地单价 land_cost_per_mu（RMB/亩）、契税/印花 deed_stamp（%）
- 建安单价 construction_psm（RMB/m² GFA）
- 开发管理费 dm_fee（% on construction，默认 4.5%）
- 中介/尽调/杂费 broker_dd_misc（金额或 RMB/m²）

**Operating（运营，逐户或blended）**
- 仓库起始租金 rent_warehouse（RMB/m²/日，on GFA，默认 1.5）、辅楼起始租金 rent_ancillary
- 名义租金率 nominal_rental_pct（有效/面租，默认 70%）
- 租金增长 rent_growth（%/年，默认 4%）、增长周期 growth_cycle（年）
- 稳定出租率 stabilized_occupancy（默认 95%）
- 租约年限 lease_term（年，默认 3）、续约概率 renewal_prob（默认 70%）
- 空置期 downtime（月）、免租期 rent_free（月/年）、押金 deposit（月）
- 物业费 property_expense（RMB/m²/日）、保险 insurance（RMB/m²/年）、成本通胀 cost_inflation（%）
- 运营方 AM 费 am_fee（% of NOI，默认 5%）、公司运营费 company_opex（RMB/年）、维护 capex

**Timing**
- 起始/拿地日、开工日、施工期 construction_months、完工日、运营起始日、招租期 leaseup_months、稳定日

**Capital（两段式债务）**
- 施工贷 LTC constr_ltc（默认 58%）、利率 constr_rate、年限、手续费 constr_fee
- 经营贷 LTV op_ltv（默认 50%，基数=稳定估值）、利率 op_rate、提款日 op_drawdown_date、手续费

**Tax（中国税制，全套）**
- VAT 租金(销项) vat_rent 9%、VAT 物业费 vat_pm 6%、VAT 附加 vat_add 12%、VAT 进项(EPC) vat_epc 9%
- CIT 25%、土地使用税 land_use_tax（RMB/m²/年，6）、城市房产税 urban_re_tax（% 租金收入，12%）、空置城市房产税
- 资本利得预提 cgt_wht 10%、股息预提 div_wht 10%、开发期现金陷阱 cash_trap（bool）
- 折旧年限 depreciation_yrs 20、土地摊销 land_amort_yrs 50、年度税务罚款 annual_tax_penalty（**见 5C.6 需确认**）

**Exit（退出，两种可选——与 income-hold 一致）**
- 持有期 hold_years（默认 4）
- exit_method：`cap_rate`（退出价 = 退出年 NOI ÷ exit_cap_rate）| `fixed_price`
- exit_cap_rate（默认 4.9%）、disposition_cost（%，默认 0.5%）

**Promote（JV 分配）**
- 基金/运营方出资比例 fund_pct 80% / op_pct 20%
- IRR 门槛 hurdles = [14%, 18%, 20%, 30%, …]
- 激励费 promotes = [0%, 15%, 20%, 25%, …]

### 5C.3 公式链（要点）

1. **逐户租约表（Lease）**：每个租户的占用面积、起租时点、面租、续约/空置/免租，按月生成 → 汇总占用率与计划租金收入。可先做 blended 版，二期再做逐户。
2. **月度现金流**：
   - 收入：租金收入、物业费收入；扣 免租、空置损失、VAT 及附加、房产税、土地使用税、物业支出、税务罚款、保险 → **NOI**；YoC = 稳定 NOI / 总成本。
   - 成本：土地、建安(按施工期摊)、DM 费、AM 费、公司运营费、押金、招租佣金、中介杂费、维护 capex。
   - 退出：Exit Value − 处置费。
   - **无杠杆项目现金流** = 上述合计。
3. **两段式债务**：施工贷按 LTC 分期提款/计息/手续费；稳定后经营贷按 LTV×估值提款，偿还施工贷并返还部分股本；各自利息与手续费。**杠杆现金流** = 无杠杆 + 债务流。
4. **税与分配**：CIT、现金陷阱(开发期截留)、股息预提 → 可分配现金。
5. **回报**：`XIRR(月度现金流, 月度日期)` 得无杠杆/杠杆 IRR；MOIC = 总分配/峰值股本。
6. **Promote 瀑布（欧式五级）**：返还资本 + 14% 优先收益优先，逐级按 promote 分给运营方；现金用尽即停。输出基金(WPARE)与运营方各自 IRR/MOIC。

### 5C.4 产出（outputs）

| key | 含义 |
|---|---|
| total_dev_cost | 总开发成本 |
| total_equity | 总股本需求 |
| stab_yoc | 稳定建成收益率 |
| exit_value | 退出价 |
| project_levered_irr / moic | 项目层面杠杆回报 |
| fund_post_promote_irr / moic | 基金计提后回报 |
| op_partner_irr / moic | 运营方(含 promote)回报 |

### 5C.5 敏感性网格（全部对 退出 cap rate）

1. 建安成本 × 退出 cap rate
2. 仓库起始租金 × 退出 cap rate
3. 租金增长率 × 退出 cap rate
4. 持有期 × 退出 cap rate
（IRR 与 MOIC 各一套）

### 5C.6 ⚠️ 已知需确认项（来自模型审计）

- **退出 cap rate 4.9% 偏激进**：建成收益率 7% 卖到 4.9%，靠 cap 压缩，是最大回报驱动。表单 help 文案标注，并在敏感性中突出。
- **年度税务罚款 RMB 1,144 万/年**：常设科目不寻常，做成可填字段且默认提示"请确认口径"。
- **经营贷提款时点**：原模型在退出前约 2 个月提款，确认是否应在稳定日提款；做成可调日期。
- **面租 vs 有效租金**：名义租金率 70% + 免租 + 空置叠加，避免与折扣重复计算。

### 5C.7 黄金校验值（回归测试，默认输入）

| 指标 | 目标值 | 容差 |
|---|---|---|
| 总开发成本 | RMB 1,073.6 M | ±0.1 M |
| 总股本 | RMB 528.8 M | ±0.1 M |
| 退出价(4.9% cap) | RMB 1,674.3 M | ±0.5 M |
| 稳定 YoC | 7.0% | ±0.1% |
| 项目杠杆 IRR / MOIC | 19.0% / 1.95x | ±0.005 / ±0.02 |
| 基金计提后 IRR / MOIC | 18.2% / 1.90x | ±0.005 / ±0.02 |
| 运营方(含 promote) IRR / MOIC | 21.7% / 2.13x | ±0.005 / ±0.02 |

### 5C.8 注册

```ts
// lib/engine/registry.ts
import { msm } from "./models/msm/definition";
import { incomeHold } from "./models/income-hold/definition";
import { logisticsDevCore } from "./models/logistics-dev-core/definition";
export const MODELS = {
  [msm.id]: msm,
  [incomeHold.id]: incomeHold,
  [logisticsDevCore.id]: logisticsDevCore,
} as const;
```

> 至此平台已含三类模板：`msm`（开发销售）、`income-hold`（简单买入持有）、`logistics-dev-core`（机构开发持有退出）。新项目按最接近的模板复制改参即可。

---

## 6. API 设计（黑匣子入口）

所有 `/api/*` 与页面均需登录（middleware 拦截）。

```
GET  /api/models                      → ModelMeta[]（不含 compute 函数）
GET  /api/models/:modelId             → { inputs, outputs, currency, name }
POST /api/models/:modelId/compute     → ComputeResult
     body: { inputs: Record<string, number|string> }
     1) Zod 按该模型字段校验 + 边界检查
     2) 调 registry[modelId].compute(inputs)
     3) 返回 outputs / cashflow / sensitivity / waterfall / warnings
```

要点：计算只在服务端执行（route handler，`runtime = "nodejs"`）；前端永远拿不到公式源码，实现真正的"黑匣子"。对输入做严格校验与限流。

---

## 7. 前端页面

- **/login**：账号或共享口令登录。
- **/（门户首页）**：模型卡片列表（名称、币种、简介、"打开"）。这是"Portal"形态。
- **/models/[modelId]**：左侧输入表单（按 group 折叠分组，RHF+Zod，带单位与默认值，含 `applyGST` / `delay_months` 开关）；右侧结果区：
  - 顶部 KPI 卡：无杠杆/杠杆 IRR、MOIC、投资人回报。
  - 现金流：月度表 + Recharts 累计曲线。
  - 敏感性：两张热力图（颜色随数值深浅）。
  - 利润瀑布：分 tier 柱状/表格，投资人 vs 开发商。
  - 警示条（warnings）：GST/延期等口径提示。
  - 「重算」按钮触发 POST compute；可加「导出 PDF/PNG」。

UI 风格：干净的机构金融风（深蓝 #1f3864 主色 + 浅灰背景 + 卡片化），可参考随附的 `MSM_UW_Model_Analysis.html` 配色。

---

## 8. 鉴权方案

**一期（最简、够用）**：NextAuth Credentials Provider + 环境变量里的用户名/密码哈希（bcrypt）；`middleware.ts` 对全站（除 /login、/api/auth）做 session 拦截。`.env`：

```
NEXTAUTH_SECRET=...
NEXTAUTH_URL=https://your-domain
APP_USERNAME=...
APP_PASSWORD_HASH=$2a$...      # bcrypt 哈希
```

**二期（多用户）**：接 Postgres+Prisma，做用户表、角色（投资人/开发商可见不同结果）、测算场景保存与分享链接。

---

## 9. 开发里程碑（建议 Claude Code 按此分阶段）

1. **脚手架**：Next.js + TS + Tailwind + shadcn；放入 reference xlsx；建目录结构。
2. **计算引擎**：`finance.ts`（XIRR）→ `models/msm/{definition,defaults,compute}.ts`；写 `msm.golden.test.ts` 直到 §5.7 全部通过。**这是项目成败的核心，先做并测通。**
3. **API**：三个 route + Zod 校验，node runtime。
4. **鉴权**：NextAuth Credentials + middleware + 登录页。
5. **前端**：门户列表 → 模型页（表单 + KPI + 现金流 + 敏感性 + 瀑布 + 警示）。
6. **打磨与部署**：响应式、导出、错误态；部署 Vercel，配环境变量。
7. **第二个模型**：实现 `income-hold`（§5B）收购持有型模板，跑通其敏感性与退出两种口径——以此验证"多模型可配置"成立。
8. **第三个模型**：实现 `logistics-dev-core`（§5C）机构开发持有退出型，含逐户租约（可先 blended）、两段式债务、中国税制、五级 promote；用 §5C.7 黄金值回归。
9. **（可选二期）**：Postgres 持久化、多用户、按角色（基金/运营方/投资人）差异化结果可见范围。

---

## 10. 验收标准

- `npm test` 中 MSM 黄金回归全绿（§5.7）。
- 未登录访问任何页面/接口被重定向到 /login。
- 在网页改动公寓单价/利率/LTV，KPI 与敏感性实时随之变化，且与 Excel 同口径一致。
- 新增一个模型只需新增 `models/<id>/` 并在 registry 注册，无需改动 API/前端框架代码（证明"可配置多模型"）。
- 计算逻辑不出现在浏览器下发的 JS 中（黑匣子成立）。

---

## 11. 粘贴进 Claude Code 的启动指令（示例）

> 我要基于本规格搭建一个 Next.js 全栈应用。请先完成里程碑 1（脚手架）与里程碑 2（MSM 计算引擎 + 黄金回归测试），并让 `tests/msm.golden.test.ts` 全部通过后再继续。计算只能在服务端运行。reference/ 下的 Excel 是公式真值，遇到与本文档不一致时以 Excel 为准并告诉我差异。

---

### 附：待确认事项（开发前最好补齐）
- "Dao Portal / Dao 2026" 的具体形态（门户布局？登录方式？多模型管理？）——贴图后可细化 §7。
- 域名与部署目标（Vercel？自有服务器？）。
- 是否需要中英文双语界面。
- 投资人与开发商是否需要**不同的结果可见范围**（影响鉴权与页面权限）。
