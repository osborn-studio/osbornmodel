# Runbook: research-backend 回滚(腾讯云 Lighthouse → Mac mini)

- **状态:C0 割接已于 2026-07-26 完成并生效。** 生产 research 后端运行在腾讯云
  Lighthouse `lhins-hok407rj`(`https://research-api.osbornmodel.com`)。本文档是
  **真实可执行的应急回滚规程**,不再是演练骨架。
- 权威:执行账本 `docs/evidence/rm2/EXECUTION_LEDGER.md`(尤其
  `rm2-C0-CUTOVER-COMPLETE`、`rm2-CORRECTION-mac-is-stale-cold-standby-not-hot-standby`、
  `rm2-HAZARD-health-watchdog-can-silently-revert-cutover`);ADR-RM-001/002/003/004。
- 标记:**[OWNER]** = 仅 owner 执行。**任何密钥值不得进入对话、git、命令行参数、
  日志或 osstack events。**

---

## ⛔ 读这一段之前不要动手:三条会毁掉回滚的事实

### 1. Mac 是 **stale cold standby**,不是热备

Mac 的 SQLite **停在割接前快照**,云端此后所有写入它一概不知,而且没有任何自动复制。
截至最近一次核查:**云端 49 jobs / 255 sections / 43 reports / 425 corpus,Mac 停在
48 / 248 / 42 / 321** —— 光语料就差 104 篇。

**直接把 Vercel 指回 Mac = 静默丢弃割接后的全部数据。**

因此回滚只有两种合法形态:

| 形态 | 何时用 | 数据后果 |
|---|---|---|
| **(a) 只读应急恢复** | 只需让用户重新看到历史数据 | 云端数据保留在云端,Mac 只读不写 |
| **(b) 完整切回** | 云端必须放弃 | **必须先跑反向同步 + 四项校验** |

### 2. 割接改的是**原子配置对**,回滚也必须成对

割接同时改了 **`RESEARCH_BACKEND_URL`** 和 **`BACKEND_API_KEY`**(云端用的是割接时
新生成的 key)。**只回滚其中一个 → 全线 401。**

> 本文件的旧版本曾写着"割接时唯一的生产变更是 `RESEARCH_BACKEND_URL`"。**那是错的**,
> 已在此更正。

### 3. `com.refundai.health` 看门狗会**悄悄撤销回滚决定**

该服务每 60 秒运行,其职责之一是"检测隧道 URL 轮换 → 改写 Vercel 的
`RESEARCH_BACKEND_URL` 并重新部署"。它无法区分"人为决定"与"URL 漂移"。

**在任何回滚过程中它必须保持关闭。** 目前它已 bootout。**重新启用前必须先移除那条
改写 Vercel 的职责**(C2 项)。

---

## 0. 前置:恢复 Mac 侧服务(C1 隔离期间它们是关闭的)

C1 隔离把三个服务 bootout 了。回滚必须先把需要的两个拉回来:

```bash
# ⚠️ 用 bootstrap,不是 start —— bootout 已把服务移出 launchd 域
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.refundai.backend.plist
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.refundai.tunnel.plist
# ⚠️ 绝不要拉起 com.refundai.health(见上文第 3 条)

sleep 10
curl -s -m 5 localhost:8990/ready          # 期望 {"ready":true,...}
```

> **为什么强调 bootout/bootstrap 而不是 stop/start:** plist 里 `KeepAlive=true`,
> `launchctl stop` 杀掉进程后 launchd 会立刻重启它 —— C0 执行时就踩过这个坑,
> 以为冻结了其实一直在服务。**只有 bootout 能真正停下。**

取当前隧道 URL(**会轮换,必须现查,不得照抄任何文档里的旧值**):

```bash
grep -oE "https://[a-z0-9-]+\.trycloudflare\.com" /tmp/refundai-tunnel.log | tail -1
```

---

## A. 只读应急恢复(形态 a,不丢云端数据)

**适用:** 云端不可用但你不想放弃云端数据,只需临时恢复对历史数据的访问。

1. 执行 §0 拉起 Mac 后端与隧道。
2. **[OWNER]** 恢复 Vercel **原子配置对**(见 §C 的正确改法),指向 Mac 隧道 +
   Mac 侧的 `BACKEND_API_KEY`。
3. **明确接受:此期间产生的新任务只写在 Mac 上**,而云端另有一份更新的数据。
   **两边都会继续分叉。** 这是应急态,不是稳态。
4. 云端恢复后,**不要直接切回去** —— 那会丢掉 Mac 上这段时间的新数据。必须先决定
   哪一侧权威,再用反向/正向同步收敛。**禁止即兴合并。**

---

## B. 完整切回 Mac(形态 b) —— 必须先反向同步

**顺序不可颠倒。**

### B1. 停止云端写入(否则边同步边分叉)

```bash
ssh z1ze 'docker stop osbornmodel-research-backend'
ssh z1ze 'docker inspect osbornmodel-research-backend --format "{{.State.Status}}"'   # exited
```

### B2. 反向同步 + 四项校验(工具已就绪)

```bash
cd research-backend
# 先只校验,不安装 —— 看清楚数据对不对
bash scripts/rm2/reverse-sync.sh

# 四项全绿后再安装(会把 Mac 现有库改名留存,不覆盖)
bash scripts/rm2/reverse-sync.sh --install
```

脚本会跨机比对 **integrity / 行数 / schema 摘要 / 逻辑摘要 / FTS 对象数**,任一不符
即非零退出且不安装。它用 SQLite **在线备份 API**,绝不 `cp` 主库文件 ——
C0 演练实证:对 WAL 驻留大量数据的库做 `cp`,得到的副本**一张表都没有**。

**❌ 停止点:** 校验不通过 → 停止,保留已产出副本,人工判断。**绝不带着未校验的数据切回。**

### B3. 拉起 Mac 服务

见 §0(bootstrap,不含 health)。

### B4. 恢复 Vercel 原子配置对

见 §C。

### B5. 验证

见 §D。

---

## C. Vercel 原子配置对的正确改法

**两个变量必须都写完,再一次部署。** 部署是原子生效点;env 写入本身不是原子的。

⚠️ **`vercel env add` 在当前 CLI 版本下无法从 stdin 读取值**,它要求 `--value`,
而那会把密钥暴露在命令行参数里。**改走 REST API,值只经 stdin 管道:**

```bash
cd portal-v2
TOK=$(python3 -c "import json,os;print(json.load(open(os.path.expanduser('~/Library/Application Support/com.vercel.cli/auth.json')))['token'])")
PROJ=$(python3 -c "import json;print(json.load(open('.vercel/project.json'))['projectId'])")
ORG=$(python3 -c "import json;print(json.load(open('.vercel/project.json'))['orgId'])")

# 1) 删旧值
vercel env rm RESEARCH_BACKEND_URL production --yes
vercel env rm BACKEND_API_KEY production --yes

# 2) 写 URL(非密钥,可用 CLI)
TUN=$(grep -oE "https://[a-z0-9-]+\.trycloudflare\.com" /tmp/refundai-tunnel.log | tail -1)
printf '%s' "$TUN" | vercel env add RESEARCH_BACKEND_URL production

# 3) 写 KEY —— 值全程只经 stdin,不进 argv
grep '^BACKEND_API_KEY=' ../research-backend/.env | cut -d= -f2- | tr -d '\r\n' | python3 -c "
import sys,json
sys.stdout.write(json.dumps({'key':'BACKEND_API_KEY','value':sys.stdin.read().strip(),
                             'type':'encrypted','target':['production']}))" \
| curl -s -X POST "https://api.vercel.com/v10/projects/${PROJ}/env?teamId=${ORG}" \
    -H "Authorization: Bearer ${TOK}" -H "Content-Type: application/json" --data @- \
| python3 -c "import sys,json;d=json.load(sys.stdin);print('❌',d['error']) if d.get('error') else print('✅ 已写入')"

# 4) 一次部署,两者同时生效
vercel --prod --yes
```

**回滚前的配置对快照**存在 `osborn-runtime/c0-rollback/vercel-prod-before-c0.env`
(割接前的值,0600)。若 Mac 的 `.env` 已变动,以该快照为准。

> **别名回切的陷阱:** `vercel alias set <旧deployment>` **只回滚代码,不回滚环境变量**。
> 旧 deployment 会拿着当前的 env 跑 → 401。**别名回切必须与本节的配置对恢复配合使用。**

---

## D. 验证清单(任何回滚形态)

- [ ] 活动源站按预期响应:`/health` 200、`/ready` `{"ready":true}`
- [ ] **未鉴权路由返回 401**(证明配置对匹配,而非鉴权被绕过)
- [ ] 带正确 key 的鉴权请求返回 200(证明**两端 key 一致**)
- [ ] `osbornmodel.com` 返回 307(认证跳转)
- [ ] 历史任务可见且数量符合预期(切回后应等于反向同步时的云端计数)
- [ ] **DCF golden 输出未变**(金融数值零漂移是硬线)
- [ ] `com.refundai.health` **仍处于关闭状态**
- [ ] 若切回 Mac:确认云端容器已停止,且云端数据仍完整保留(未删除加密卷)
- [ ] 账本追加一行:仅时间、状态码、计数、摘要,**不含任何值**

---

## E. 容器级回滚(源站保持在腾讯云)

若问题是镜像而非平台,不必动 Vercel:

```bash
ssh z1ze 'docker images --format "{{.Repository}}:{{.Tag}}" | grep osbornmodel'
# 编辑 /var/lib/osbornmodel/compose/docker-compose.yml 换回上一个已知良好 tag
ssh z1ze 'cd /var/lib/osbornmodel/compose && docker compose up -d'
ssh z1ze 'curl -s -m 5 http://127.0.0.1:8990/ready'
```

镜像构建于主机本地(**未使用 TCR**),旧 tag 保留在本地镜像库。
数据在 LUKS 加密卷 `/var/lib/osbornmodel`(**不是 CBS 云硬盘**),与镜像无关,
换 tag 不影响数据。

---

## F. 与本文档配套的事实(避免再次脱节)

| 项 | 实际情况 |
|---|---|
| 平台 | 腾讯云 **Lighthouse** `lhins-hok407rj`(不是 CVM) |
| 存储 | **LUKS 文件加密卷** `/var/lib/osbornmodel`(不是 CBS 独立云硬盘) |
| 镜像 | **主机本地构建**(未使用 TCR) |
| 密钥 | 加密卷上的 `secrets/backend.env`,容器只读挂载;**不经 docker env** |
| 反代 | 主机 nginx,站点 `osbornmodel-research-api`,与 `ostag-monitor`、`fove` 共存 |
| 外部监控 | GitHub Actions availability(5 分钟告警)+ synthetic-proof(6 小时深检);**未采用 UptimeRobot** |
