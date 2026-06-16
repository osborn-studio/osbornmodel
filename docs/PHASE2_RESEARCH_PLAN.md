# RE-Fund-AI Phase 2 · 研究平台泛化 — OSStack 编排计划

**日期**: 2026-06-16 · **PM**: OSStack（看板 board=default）· **沿用** PHASE1 模式

## 来源与范围
《AI需求调研_Jason&Vivian.docx》9 条全 Need。一期交付 #1 尽调 + #4 入口 + 集成 #2 建模。
二期与需求方对齐取**研究群三件**（复用一期 research-backend 管线）：

| 需求 | 任务类型 | 输入 | 产出 |
|---|---|---|---|
| #5 投资人&LP动向 | `investor-tracking` | 名录（每行一个）+ 周期 | 每对象一段近期动态 |
| #6 投资并购事项抓取 | `ma-scan` | 关键词 | 已发生并购 + 并购意向 两段 |
| #9 私募基金 Portfolio | `pe-portfolio` | 基金名 | 概览 + 项目明细 + 近期动态 三段 |

核心工程：把后端从单一尽调**泛化为研究任务注册表**（`src/tasks/`），新增三类复用 `draftSection`/`verifySection`/`assembleReport`。

## 生命周期（design → code → verify → deploy）
| 卡 | 角色 | 状态 |
|---|---|---|
| 设计：spec + 11 任务 plan | claude | ☑ |
| 编码：后端泛化(report/db/registry/run/routes) + 3 任务 + portal(代理/工作台/卡片) | claude-code（5 批 subagent） | ☑ |
| 测试验证：后端 90 测试 + portal 26 测试 + 构建 + mock/真实三类型冒烟 | claude-code | ☑ |
| 部署上线：EdgeOne 重部署 + 公网三类型真实冒烟 | claude-code + 隧道后端 | ☑ |

## 关键产物
- spec: `docs/superpowers/specs/2026-06-16-research-platform-phase2-design.md`
- plan: `docs/superpowers/plans/2026-06-16-research-platform-phase2.md`
- 后端: `research-backend/src/tasks/{types,registry,diligence,investor-tracking,ma-scan,pe-portfolio}.ts`；泛化 `db.ts`(task_type/input_json)、`run.ts`(registry)、`routes.ts`({taskType,input})、`report.ts`(title/subtitle/notices)
- portal: `lib/research-tasks.ts`、`components/ResearchPanel.tsx`、`app/research/[taskType]/...`、`app/api/research/*`、首页 3 卡；`ReportViewer` 加 apiBase
- 测试: 后端 90、portal 26（一期全部保持绿）

## 部署形态（同一期，临时）
EdgeOne portal（公网）+ 本机 research-backend（DeepSeek 主 + Qwen 校验 + Tavily 搜索）经 cloudflared 隧道。env：RESEARCH_BACKEND_URL/BACKEND_API_KEY + 三 provider key。
> 脆弱点同一期：隧道 URL 临时、依赖本机常开。永久化 = 后端上常驻主机 + 固定域名。

## 三期备忘
#7 可比公司/交易（结构化对照表）· #8 财务三表自动搭建（计算引擎）· #3 资管报告（模板问答引擎）。
