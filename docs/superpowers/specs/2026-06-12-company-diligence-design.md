# 公司智能尽调（Company Diligence）· 第一期设计

**日期**: 2026-06-12 · **来源需求**: 《AI需求调研 已填写_Jason & Vivian.docx》需求 #1（核心）+ #4（最小整合）
**宿主**: RE-Fund-AI portal-v2（已上线 EdgeOne：https://re-fund-ai-nb2fljg2.edgeone.cool）
**编排**: OSStack 角色化流水线（设计 → 编码 → 测试验证 → 部署）

---

## 0. 背景与范围决策

需求文档中 9 条需求全部标注为「Need（后续升级为Must）」，无现成 Must 切分。
与用户对齐后确定：

- **第一期**：公司/产业链智能尽调（需求 #1）+ 统一入口最小整合（需求 #4 的门户卡片层面）。
  集成已有投资建模（需求 #2，portal-v2 已实现 3 模型）。
- **第二期候选**：#5 投资人&LP动向、#6 并购抓取、#3 资管报告、#4 完整统一交互界面；
  后端搬迁公司内网/本地（满足 #1 的本地部署保密要求）；PPT 导出；定时自动更新。
- **第三期候选**：#7 可比公司、#8 财务三表、#9 PE Portfolio 统计、产业链图谱可视化。

### 已确认的关键决策
| 决策 | 选择 |
|---|---|
| 数据获取 | LLM 研究 Agent + 联网搜索（不对接万得/Pitchbook 等付费源） |
| 部署形态 | portal-v2 前端保留 EdgeOne；新增独立 Node 后端跑长任务研究 Agent；一期上云、二期搬本地 |
| LLM | Claude 主力（原生 web search）+ 第二模型交叉校验；**provider 无关适配层**（用户现有其他家 key，需兼容 OpenAI 形接口 + 独立搜索 API） |
| 凭证 | 全部走环境变量，不入仓库、不内联进构建产物（沿用 EdgeOne 部署的教训） |

---

## 1. 架构总览

```
portal-v2 (Next.js 16 / EdgeOne edge)         research-backend (Node 22+, 长任务)
┌─────────────────────────────┐               ┌──────────────────────────────────┐
│ /diligence        新增页     │  服务端代理    │ POST   /jobs        创建尽调任务   │
│  · 表单：公司名 + 备注/侧重    │ ──────────►  │ GET    /jobs/:id    状态+进度      │
│  · 任务列表 + 进度轮询        │ ◄──────────  │ GET    /jobs/:id/report  报告HTML │
│  · A4 报告查看 / 打印         │   JSON       │ worker: 研究 Agent 流水线          │
│ /models/*         已有建模    │               │  实体确认→规划→7段检索起草→        │
│ 首页: 尽调+建模卡片(需求#4)    │               │  交叉校验→A4 报告汇编              │
│ 复用现有口令登录/HMAC 会话     │               │ 存储: SQLite (jobs/sections/      │
└─────────────────────────────┘               │        reports)                  │
                                              └──────────────────────────────────┘
                                                LLM 适配层 + 搜索适配层（见 §3）
```

**信任边界**：浏览器永不直连后端。portal-v2 的 API 路由（edge runtime）校验登录会话后，
携带 `BACKEND_API_KEY`（服务端环境变量）代理转发到后端；后端仅接受带该 key 的请求。
研究 prompt、关键词策略、校验逻辑均只存在于后端 —— 延续「黑匣子」原则。

**为何独立后端**：研究任务需多步联网检索+多次 LLM 调用，单任务运行数分钟，
EdgeOne 边缘函数（秒级、请求内）无法承载；独立 Node 服务也为二期整体搬迁
公司内网/本地（#1 的保密要求）预留了清晰边界。

---

## 2. 研究 Agent 流水线（后端核心）

输入：`{ companyName: string, notes?: string }`（notes = 用户补充的侧重点/背景）

| 阶段 | 行为 | 产物 |
|---|---|---|
| 1. 实体确认 | 检索公司名，确认主体（全称/上市与否/代码/官网/简介）；歧义时选最可能主体并在报告标注 | `entity` |
| 2. 规划 | 基于实体类型（如是否制造业）生成 7 段研究要点清单 | `plan` |
| 3. 分段研究 ×7 | 每段：联网检索（多组关键词）→ 阅读结果 → 起草该段（含来源 URL 引用） | `sections[7]` |
| 4. 交叉校验 | 第二模型逐段复核：抽取关键事实清单 → 标注 `verified / low-confidence / conflicting`，冲突项附说明 | `verification` |
| 5. 报告汇编 | 模板渲染 A4 可打印 HTML：封面（公司/日期/置信总评）+ 7 段正文 + 来源附录；低置信/冲突标记内联展示 | `report` |

**7 段研究模板**（严格对应需求 #1 的期望输出）：
1. 所在行业 —— 现有规模与未来预测、支持/限制政策、最新趋势；**若制造业**：中国及全球产能、已投产量、产能利用率、供给/需求量、供大于求或供小于求判断、产品价格走势
2. 市场竞争格局与竞争对手各自优劣势
3. 业务模式、产品介绍及特点
4. 主要客户
5. 战略合作伙伴
6. 主要供应商及供应的主要产品 —— 各主要产品成本占比、市场供求、价格走势、技术难易、是否有瓶颈
7. 主要股东情况 —— 股东名字、财务状况、信用情况、监管处罚与负面新闻

**进度可见性**：每阶段完成即更新 job 进度（`stage` + `completedSections/7`），前端轮询展示。

**失败语义**：单段检索/起草失败 → 重试 1 次 → 仍失败则该段降级为「未能获取，需人工补充」
并继续后续段（部分成功优于整单失败）；实体确认失败 → 整单失败并给出原因。
LLM/搜索调用全部带超时与有限重试；任务整体设硬超时（默认 30 分钟）。

---

## 3. LLM / 搜索适配层（provider 无关）

```ts
interface LlmProvider {
  generate(req: { system?: string; prompt: string; maxTokens?: number }): Promise<string>;
  // 仅 Anthropic 原生支持；其他 provider 由「搜索适配层 + generate」组合模拟
  generateWithSearch?(req: { system?: string; prompt: string }): Promise<{ text: string; citations: Citation[] }>;
}
interface SearchProvider {
  search(query: string, opts?: { recencyDays?: number }): Promise<SearchResult[]>; // {title,url,snippet}
}
```

- **实现**：`anthropic`（messages API + 原生 web_search 工具）、`openai-compat`
  （OpenAI/DeepSeek 等 chat/completions 形接口）、搜索 `tavily`（或 serper，二选一先做 tavily）。
- **路由**：`PRIMARY_PROVIDER`（主研究）、`VERIFIER_PROVIDER`（交叉校验，应与 PRIMARY 异厂）。
  PRIMARY 为 anthropic 时直接用原生搜索；为 openai-compat 时用 `SearchProvider.search()`
  先检索再把结果塞进 prompt（research-by-retrieval 模式）。
- **环境变量**：
  `PRIMARY_PROVIDER` / `PRIMARY_API_KEY` / `PRIMARY_BASE_URL` / `PRIMARY_MODEL`、
  `VERIFIER_*` 同构、`SEARCH_PROVIDER` / `SEARCH_API_KEY`、`BACKEND_API_KEY`、`PORT`。
- **Mock provider**：`mock`（从 fixture 文件回放），用于全链路测试与无 key 开发。

---

## 4. 后端服务（research-backend/）

- **技术**：Node 22 + TypeScript + Hono（轻量、可移植内网）+ better-sqlite3；进程内任务队列
  （并发 1，FIFO；一期用户量小，无需外部队列）。
- **API**（全部要求 `Authorization: Bearer <BACKEND_API_KEY>`）：
  - `POST /jobs` `{companyName, notes?}` → `{jobId}`；
  - `GET /jobs` → 任务列表（最近 N 条）；
  - `GET /jobs/:id` → `{status: queued|running|done|failed, stage, progress, error?}`；
  - `GET /jobs/:id/report` → 报告 HTML（done 时）。
- **存储**（SQLite，单文件，便于搬迁）：`jobs`（id/company/notes/status/stage/progress/error/时间戳）、
  `sections`（jobId/idx/title/draftMd/verifyStatus/citationsJson）、`reports`（jobId/html）。
- **报告为服务端渲染的自包含 HTML**（内联样式，A4 @media print），portal 直接以 iframe/srcdoc 展示，
  打印即所见 —— 不引入 PDF 生成依赖（PPT/PDF 导出留二期）。

## 5. 前端（portal-v2 增量）

- `/diligence`：发起表单（公司名必填 + 备注选填）、任务列表（状态/进度条/阶段文案）、
  报告查看页（iframe + 打印按钮）。沿用 portal-v2 现有 IBM Plex 机构金融 UI 风格。
- `app/api/diligence/*` 代理路由（edge runtime）：会话校验（`isAuthenticated()`，沿用现有）→
  转发后端，注入 `BACKEND_API_KEY`。环境变量：`RESEARCH_BACKEND_URL`、`BACKEND_API_KEY`。
- 首页新增「公司智能尽调」入口卡片，与建模卡片并列（即需求 #4 的一期形态）。
- 轮询：任务运行中每 5s 拉一次状态；页面关闭不影响后台任务。

## 6. 测试策略

- **单元**：7 段模板规划器、报告汇编器（golden HTML 片段）、provider 适配层（mock HTTP）、
  校验结果合并逻辑（verified/low-confidence/conflicting 三态）。
- **集成**：mock provider 全链路 —— 提交任务 → 流水线跑完 → 报告含 7 段与来源附录；
  失败注入（某段检索失败 → 报告该段降级标注；实体失败 → job failed）。
- **golden fixture**：固定样本公司（fixture 回放检索结果），断言报告结构稳定。
- **portal 侧**：代理路由鉴权（无会话 401 / 伪造 cookie 401 / 正常转发）。
- 真实 key 的 E2E 冒烟（1 家真实公司）在部署阶段人工跑一次，不进 CI。

## 7. 部署（一期）

- **前端**：沿用 `edgeone pages deploy -n re-fund-ai -e production -a global`；
  新增 env：`RESEARCH_BACKEND_URL`、`BACKEND_API_KEY`（EdgeOne 项目环境变量；
  注意 EdgeOne 仅向路由函数注入 env，代理路由在路由函数层，满足约束）。
- **后端**：可跑长任务的 Node 主机（建议国内轻量云服务器，Docker 或 pm2）；
  HTTPS 反代（Caddy 自动证书）；env 注入密钥。部署细节在实现计划中固化为脚本+文档。
- **保密注记**：一期云端后端仅处理「公开信息尽调」，不上传内部文件；
  内部资料类需求（#3 资管报告等）留待二期本地化后再做 —— 与文档保密要求一致。

## 8. OSStack 编排

沿用 RE-Fund-AI v2 模式：OSStack 看板建 4 张卡（设计 → 编码 → 测试验证 → 部署上线），
PM 视角跟踪；设计已由本 spec 完成，编码/测试由 Claude Code 执行，验证含黄金回归与
代理鉴权检查，部署复用 EdgeOne CLI + 后端主机脚本。生命周期文档落在
`docs/PHASE1_DILIGENCE_PLAN.md`（OSStack 计划卡的镜像）。

## 9. 非目标（明确不做，防 scope creep）

PPT/PDF 导出；定时自动更新与订阅推送；产业链图谱可视化；多用户独立账号体系
（沿用现有共享口令，分级权限是二期 #4 的事）；付费数据源对接；
需求 #3/#5/#6/#7/#8/#9 全部；后端本地化搬迁（二期）。
