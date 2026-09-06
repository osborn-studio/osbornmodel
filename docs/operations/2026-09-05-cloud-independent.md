# 2026-09-05：现有应用脱离 Mac 后台的修复与验收

状态：本轮限定用例已通过生产验收；新增金融能力尚未实现，由用户安排 Sol 执行。
运行实现：分支 `codex/cloud-independent-playground`，实现提交至 `8adb459`。未覆盖原 `model-publish` 的用户改动。

## 发现与已处理

1. **生产地址漂移。** Vercel 的 RESEARCH_BACKEND_URL 实际为一个旧 trycloudflare 地址，而不是文档中已存在的云端入口。此次改为固定 `https://research-api.osbornmodel.com`。只能证明本次观测，不声称过去两周没有云流量或 DNS 必为 NXDOMAIN。
2. **防回退到桌面。** 构建及运行时只准固定 origin；禁止 userinfo/path/query/hash，代理不自动跟随重定向。Mac 已部署的 health/tunnel 脚本备份后替换为只读检查/退役 stub，三个 launchd 项继续 disabled。仓库 install/supervise/tunnel 同样退役。
3. **数据库真实缺陷。** Buffett transition 的 ON CONFLICT 列名与 RETURNS TABLE 的 run_id 输出变量冲突，云库复现 42702；0018 改为现存具名约束。错误分支实跑又发现 40001 业务版本冲突会等待约130秒且得不到预期结构化错误；0019 使用 PT409，集成验收约11秒通过。历史迁移字节均保留。
4. **代理运行环境兼容性。** 加固后的原 Edge 声明研究代理在生产批量返回 BACKEND_UNREACHABLE/502，不能只信本地 Node 单测。全部共享云代理改为显式 Node 后，六类列表均200，报告与固定云端逐字一致。没有假称已定位平台内部具体哪一个 Fetch API 选项。已将实际浏览器 API 失败纳入验收，防止页面200掩盖错误。
5. **目录一致性。** 23 路由与23卡片/运行分类一一对应，补 Buffett/valuation-core/CXMT；保留 Hub 来源与版本，修正三包 eval 数量。新增运行位置/开关未开放说明，不把 Hub 分数变成在线健康承诺。窄屏技能页不横向溢出。

数据库修复的背景与选择参考官方 [PostgREST 40001 重试问题](https://github.com/PostgREST/postgrest/issues/3673) 和 [PostgreSQL 对序列化失败的定义](https://www.postgresql.org/docs/16/mvcc-serialization-failure-handling.html)。本次永久业务冲突不应伪装成可重试的事务序列化失败。

## 生产形态与边界

- 门户/权限/数值计算：Vercel。
- 研究 worker 与 AI 生成：腾讯云自启动容器 `osbornmodel-research-backend`，版本 `b26326a`；本轮未改共享宿主、nginx 全局配置或其它业务。
- 云 worker 采用 PostgreSQL 持久存储；供应商配置为云 API，不是桌面 LLM。nginx 代理超时660秒已核对，不为解决臆测的60秒默认值去重配共享主机。
- 浏览器计算是产品原有设计，不是“本地后台服务”。市场/运营看板会在浏览器保存手工输入；文章文本零存储；DC平台和信号台账是交互会话。未承诺跨设备同步。

最终复验部署：
`https://osborn-model-3avps5wq0-gilosbornhellos-projects.vercel.app`
Vercel ID：`dpl_7Rg2EpKK6Dsn98RVR8P5ASVgsQRg`，alias：`https://osbornmodel.com`。
该次 CLI 上传使用的应用源码对应 `8adb459` 内容，上传开始时最后一组源码尚未提交，故不要把平台记录的旧 git SHA 当成源码已干净关联；接手者收编后应从干净提交部署一次，完善 commit ↔ deployment 关联。

实际部署函数配置已读取，不只检查代码声明：DCF/Pitch/Review 为 nodejs22.x、300秒；search 为120秒；七条短云代理为60秒。代理请求时限分别240/90/15秒。Vercel 构建使用22.23.2，项目锁定的本地验证版本为22.23.1，平台只能选主版本，不能宣称补丁版本严格一致。

四个生产开关 RUN_PERSISTENCE_ENABLED、RUN_HISTORY_ENABLED、RUN_REPLAY_ENABLED、BUFFETT_WORKFLOW_ENABLED 已在云库演练后分开打开。未改变真实成员权限，没有发邮件。

## 功能证据

所有 JSON 在 [验收证据目录](../evidence/cloud-independent-2026-09-05/)；只留状态、路径、合成 run/job ID、耗时和产物摘要，没有凭据、真实成员输入或报告全文。

| 应用范围 | 本轮实际检查 | 结果 / 证据 |
|---|---|---|
| 7 注册数值模型 | 默认输入计算、幂等重复、本人历史、另一账号拒读、固定版本重放无差异 | 42 项通过；models-production.json。第一批的 Buffett 创建因合成账号并行测试用尽分钟配额返回429，保留原失败记录，不伪改为通过 |
| 1 可审计估值工作台 | CXMT / generic DCF / Nike 三种现有 profile 实算 | 三项200且非空；models-production.json 与独立 buffett-production.json |
| 1 Buffett 工作流 | 创建、同键去重、本人/他人读取、连续两步、旧快照重放、外人 transition拒绝、旧revision409 | 独立低速复验9项全通过；buffett-production.json。没有放宽限流绕过测试 |
| 6 研究任务 | 生产提交到done并生成报告；每类跨账号读取拒绝 | research-evidence.json；固定云入口修复后的中间部署完成这些任务 |
| 同6任务最终部署复验 | 六类列表200；门户报告、固定云端报告、首次保存摘要三方一致 | proxy-node-final.json 共12项通过；报告约7.8–64.9KB。最终部署复用了已完成合成任务，没有重复消耗六次完整研究 |
| 3 同步 AI 应用 | Review、Pitch、DCF 每个运行5次；检查非空结构、Review评论数和摘要、DCF包含输入公司 | generative-final.json，15次全部通过；只代表限定功能/低负载样本，不是事实准确性审计或容量SLA |
| 5 浏览器计算应用 | 文章样例评分/短文拒绝；市场/运营输入重算及刷新保存；DC输入改变估值；信号JSON产生台账 | browser-node-final.json 全部通过 |
| 23应用页面与技能目录 | 授权账号页面、23卡/运行标签、320/768/1024/1440技能页布局 | 23页面和10操作/布局检查通过；无 pageerror、无失败API响应 |
| 非桌面网络依赖 | 浏览器拦截 localhost/私网/临时隧道，记录实际访问host | 未触发任何拦截；浏览器只请求 osbornmodel.com；服务器代理固定云地址；Mac三项launchd disabled |

生成耗时（5次每应用）：Review平均8.565秒/最大9.460秒；Pitch平均4.916秒/最大6.578秒；DCF平均6.508秒/最大9.008秒。通用搜索返回非空结果，3.677秒。这不是计划中的结构化金融数据搜索已上线。

验证记录：

- 完整单测：144文件通过，1个 opt-in 云集成文件默认跳过；1528测试通过、1跳过。
- 真实云数据库 opt-in 集成单独通过：正常提交、不可变历史、非法/越权/CAS/幂等冲突、普通账号直接RPC拒绝、限流允许/拒绝/窗口恢复。
- 本地生产构建与最终 Vercel 云构建通过；更改文件 lint 无错误；原全仓 lint 191个既有警告，0错误。
- Mac 本轮用于云库演练的临时 Next 前端已停止。没有启动 Mac research/backend/tunnel。
- 两个临时合成账号已禁用并加登录封禁，保留合成审计行；未删除真实数据。原 health/tunnel 副本可在 `/Users/osborn/Library/Application Support/refundai/retired-20260905.SQ4ysE` 找回。
- 浏览器首次自动化使用 DOMContentLoaded 太早点击，未等交互脚本就绪；改为等待 load 后五应用全部通过。研究页面有轮询，因此不把 networkidle 作为所有页面的等待条件。

## 回滚与接手动作

1. 当前已部署修复，尚需由 Sol 完成分支审查/CI/安全收编及干净提交部署关联；不要重做已有云迁移。
2. 关闭单包开关可停止新运行。故障时留存记录，不恢复临时隧道、不删除模型/工作流历史。
3. SQL只增加前向修复；不要改旧迁移或在生产盲目恢复含42702/40001问题的函数。备份定义留作比较，回滚先关功能开关。
4. Preview 默认不带生产密钥。若旧预览环境有隧道地址，构建守卫会拒绝，应修正预览配置而非绕过守卫。
5. F0顺便纠正技能页“确定性 CLI”统计的含义：目前按包内存在脚本计数，不能将23个脚本包解释成23个确定性模型。运行位置分类已另行展示，这个旧统计文案不属于新增金融能力的可用性证明。

本记录证明现有应用的限定基础功能无需个人电脑后台即可工作，不证明所有输入、所有导出、所有并发/故障组合或真实金融数据覆盖均已穷尽。新增10项仍按独立方案逐包实施。
