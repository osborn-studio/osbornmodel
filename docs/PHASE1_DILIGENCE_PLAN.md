# RE-Fund-AI Phase 1 · 公司智能尽调 — OSStack 编排计划

**日期**: 2026-06-12 · **PM**: OSStack（项目经理 Agent）· **沿用**: `docs/REBUILD_PLAN.md` 模式

## 来源
《AI需求调研 已填写_Jason & Vivian.docx》：9 条需求全为 Need（后续升级 Must）。
与需求方对齐后一期取 **#1 公司/产业链智能尽调**（核心）+ **#4 统一入口**（门户卡片级），
集成已有 #2 投资建模；其余入二/三期（见 spec §0）。

## 角色与生命周期（design → code → verify → deploy）
| # | 卡片 | 角色 | 状态 |
|---|---|---|---|
| 1 | 设计：spec + 实现计划 | claude (design) | ☑ |
| 2 | 编码：research-backend + portal 增量 | claude-code | ☑ |
| 3 | 测试验证：后端测试套件 + portal 回归 + mock 全链路 + 构建 | claude-code / codex | ☑ |
| 4 | 部署上线：后端主机 + EdgeOne 重部署 + 真实 key 冒烟 | claude-code + 用户 | ☐ |

## 关键产物
- spec: `docs/superpowers/specs/2026-06-12-company-diligence-design.md`
- plan: `docs/superpowers/plans/2026-06-12-company-diligence-phase1.md`
- 代码: `research-backend/`、`portal-v2/`（/diligence + 代理路由 + 首页卡片）
- 部署: `research-backend/DEPLOY.md`、EdgeOne env（RESEARCH_BACKEND_URL / BACKEND_API_KEY）

## 二期 / 三期（备忘）
二期：#5 投资人&LP动向、#6 并购抓取、#3 资管报告、后端本地化（保密）、PPT 导出、定时更新、分级账号（#4 完整版）。
三期：#7 可比公司、#8 财务三表、#9 PE Portfolio、产业链图谱。
