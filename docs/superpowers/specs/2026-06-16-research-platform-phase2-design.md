# RE-Fund-AI Phase 2 · 研究平台泛化 + 投资人动向/并购抓取/PE组合 设计

**日期**: 2026-06-16 · **来源**: 《AI需求调研_Jason&Vivian.docx》#5、#6、#9（均 Need）· **PM**: OSStack

## 0. 范围
一期建成的 `research-backend`（联网检索 + 双模型交叉校验 + 任务队列 + 报告汇编 + provider 无关层）目前**硬编码为单一「公司尽调」**。二期把它**泛化为多研究任务类型**，并新增三类（全部复用同一管线）：

| 任务类型 id | 需求 | 输入 | 产出 |
|---|---|---|---|
| `diligence` | #1（已有） | 公司名 + 侧重 | 7 段公司尽调报告 |
| `investor-tracking` | #5 投资人&LP动向 | 名录（多个投资人/LP）+ 追踪侧重 | 每个对象一段「近期动态」（新增投资/市场拓展/撤资/投资成果） |
| `ma-scan` | #6 并购事项抓取 | 关键词（行业/企业/产品） | 两段：已发生并购事项（买卖方/标的/时间/比例/对价/估值/方案）+ 并购意向 |
| `pe-portfolio` | #9 PE 组合统计 | 基金名 | 三段：组合概览 + 主要被投/收购项目（时间/背景/价格/财务表现）+ 近期动态 |

**非目标（三期）**：#7 可比公司（需结构化对照表）、#8 财务三表、#3 资管报告。

## 1. 后端架构：研究任务注册表

新增 `src/tasks/`：每个任务类型实现统一接口，`run.ts` 变为通用编排。

```ts
// src/tasks/types.ts
export interface ResearchPlan {
  units: SectionPlan[];                       // 复用一期 SectionPlan（idx/title/brief/queries）
  report: { title: string; subtitle: string; notices?: string[] };
}
export interface ResearchTask {
  id: string;
  label: string;
  validateInput(input: unknown): { ok: true; value: TaskInput } | { ok: false; error: string };
  // 生成研究计划：可调用 search/llm（如尽调做实体确认、PE 先检索组合公司）
  plan(input: TaskInput, deps: PlanDeps): Promise<ResearchPlan>;
}
```

- **registry.ts**：`getTask(id)` / `listTasks()`，注册 4 个类型。
- **diligence 任务**：把一期 `entity.ts`(resolveEntity) + `sections.ts`(buildPlan) 包进 `tasks/diligence.ts`，行为不变；report.title 由 entity 派生。
- **investor-tracking**：`units` = 每个名录条目一个 unit（title=对象名，brief=「检索近 N 期：新增投资、市场拓展、撤资、投资成果、对外表态」，queries=对象名相关）。
- **ma-scan**：`units` = [已发生并购事项, 并购意向]，brief 含字段清单。
- **pe-portfolio**：`plan` 先用 search/llm 列出该基金主要被投企业，`units` = [组合概览, 主要项目明细, 近期动态]。

`run.ts` 泛化：`getTask(job.task_type)` → `task.plan(input)` → 复用 `draftSection`/`verifySection`（**不改**）→ `assembleReport(report.title/subtitle/notices)`。降级/重试/超时/重启恢复逻辑不变。

## 2. 存储（向后兼容迁移）
`jobs` 表加列 `task_type TEXT NOT NULL DEFAULT 'diligence'`、`input_json TEXT`。保留 `company`（复用为展示标题 `title`）、`notes`。
- 新方法 `createResearchJob(taskType, title, inputJson)`；旧 `createJob(company, notes)` 委托为 `diligence`（一期测试与 API 不破）。
- `listJobs(taskType?)` 增加可选类型过滤。
- `JobRow` 增 `task_type`、`input_json`。

## 3. 后端 API（向后兼容）
- `POST /jobs`：受理 `{taskType, input}`；**兼容**旧 `{companyName, notes}`（视为 diligence）。校验 taskType ∈ registry 且 input 合法。
- `GET /jobs?taskType=`：可选过滤。
- `GET /jobs/:id`、`GET /jobs/:id/report`：不变。
- bearer 鉴权不变。

## 4. report.ts 泛化
`ReportInput` 由 `{entity, company, notes}` 改为 `{title, subtitle, notices?, sections, generatedAt}`。封面用 title/subtitle，`notices` 渲染为提示条（尽调的实体歧义、PE 的「组合范围」等）。安全加固（safeLink + 转义）保留。

## 5. Portal 前端
- **首页**：在尽调卡片后新增 3 张研究卡（#5/#6/#9），链到 `/research/<taskType>`。
- **通用工作台** `/research/[taskType]/page.tsx`：按 taskType 渲染对应表单（client 配置 map：investor-tracking=多行名录文本域+周期；ma-scan=关键词；pe-portfolio=基金名）；列出该类型任务、轮询、跳报告。
- **报告页** `/research/[taskType]/[jobId]/page.tsx`：复用 `ReportViewer` 组件。
- **代理路由** `/api/research/jobs`(GET 列表带 taskType / POST 建任务)、`/api/research/jobs/[jobId]`、`/api/research/jobs/[jobId]/report`：均 `isAuthenticated()` 鉴权 + 注入 BACKEND_API_KEY 转发（复用 `lib/backend-proxy.ts`）。
- 一期 `/diligence` 与 `/api/diligence/*` **保持不变**（继续可用）。

## 6. 测试
- 后端：每个新任务 `tasks/*.test.ts`（validateInput + plan 用 mock provider/search 断言 units/report）；registry 测试；db 迁移测试（task_type/input_json/listJobs 过滤 + 旧 createJob 仍为 diligence）；run.ts 泛化集成测试（mock 跑通三类型到 done）；routes 测试（{taskType,input} + 旧 {companyName} 兼容、taskType 过滤）。一期既有测试全部保持绿。
- portal：research 代理路由测试（鉴权 401、转发、taskType 透传）；既有回归。
- mock 全链路：三类型各 mock 跑到 done 出报告。

## 7. 部署
EdgeOne 仅需 portal 重部署（新页面/路由）；后端在本机（或常驻主机）`research-backend` 重启加载新代码。env 不变（沿用 RESEARCH_BACKEND_URL/BACKEND_API_KEY + 三个 provider key）。上线冒烟：三类型各在公网发起一单 → 出报告。

## 8. OSStack 生命周期
看板 4 卡：设计 → 编码 → 测试验证 → 部署（card_d8c34848 / df1fe480 / 40c13f8a / 31170df1）。

## 9. 风险与回退
- 泛化触碰 run.ts/db.ts/report.ts/routes.ts（一期核心）→ 全程 TDD + 一期测试不破为门禁；diligence 行为零变更由其测试守护。
- PE 组合「先检索再规划」可能慢/不稳 → plan 阶段失败则降级为单 unit「组合概览」。
- tunnel 仍为一期临时方案，二期不改部署形态。
