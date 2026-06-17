# RE-Fund-AI Phase 3 起步 · 数据中心产业链尽调 — OSStack 编排

**日期**: 2026-06-16 · **PM**: OSStack（board=default）· 来源《Presentation2.pptx》(DC PRD)

## 范围（本轮 = PRD Slide 1）
新增 research 任务类型 **`industry-chain` 产业链全景尽调**，复用 Phase 2 research-backend 注册表与 portal 通用工作台：
- 输入行业（如「数据中心」）→ 拆解上中下游细分领域（DC 用 PPTX 内置 10 领域保真；其他行业 LLM 拆解 + DC 兜底）。
- 每个细分领域按 PPTX 给定的 **15 维标准框架**（分区域市场规模/复合增速/生命周期/政策能耗/核心技术/热点/壁垒/价值分配毛利/供需产能/竞争格局/对中游DC影响/短期商业机会/中长期投资机会/风险/高频指标）+ 多区域（默认 澳日韩东南亚欧中北美 7 区）联网研究。
- 双模型交叉校验 → 产业链全景 A4 报告（按【上游】【中游】【下游】分组）。

DC 内置 10 细分领域：上游(IT核心硬件/机房机电配套/基础资源软件)·中游(工程服务/IDC运营/算力增值)·下游(AI互联网/金融/政府公共/实体数字化)。单次 = 概述 + 10 领域 = 11 research units。

## 生命周期（design → code → verify → deploy）— 全部 ☑
| 卡 | 内容 | 状态 |
|---|---|---|
| 设计 | spec/plan（`docs/superpowers/plans/2026-06-16-industry-chain-diligence.md`） | ☑ |
| 编码 | `research-backend/src/tasks/industry-chain.ts`(15维模板+DC结构+LLM拆解) + 注册；portal `lib/research-tasks.ts` + 首页卡 | ☑ |
| 测试 | 后端 97 测试 / portal 26 测试 / 构建绿；mock 数据中心冒烟 done 11/11，10 领域齐全 | ☑ |
| 上线 | 本机后端(DeepSeek+Qwen+Tavily)+cloudflared 隧道 + EdgeOne 重部署 + 公网真实「数据中心」冒烟 | ☑ |

pipeline（run.ts/report.ts/队列/provider）零改动——units 通用抽象直接承载。

## PRD 后续（Slide 2，未做）
1. DC 投资模型建模测算工具（带 UI）— 走 lib/engine 模型注册，类似现有 3 模型
2. 项目介绍资料模板→上传→自动生成 PPT→对话调整
3. 项目投资上会报告模板 + 生成工具
4. 市场追踪 Dashboard（供需/竞品/租户/租金/土地成交/成熟项目交易）
5. 项目开发运营 Dashboard + 资管报告

## 部署注意（同 Phase 1/2）
后端在本机 + 临时隧道，依赖本机常开、隧道 URL 重启即变。永久化 = research-backend 上常驻主机 + 固定域名（见 research-backend/DEPLOY.md）。
