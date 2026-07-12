# RE-Fund-AI · 部署上线（公网）

> **⚠️ 2026-07-12 事实更新（审计 re-fund-ai#2）**：EdgeOne 旧址已于 2026-07-03
> 下线（下文 §0 的 URL 现返回 404）。**当前生产 = Vercel 项目 `osborn-model`，
> 域名 `https://osbornmodel.com`**（Supabase 认证门控）；research-backend 跑在
> Mac mini（launchd `com.refundai.backend`），经 cloudflared quick tunnel 暴露，
> URL 由 `ops/tunnel-sync.sh` 同步进 Vercel env。以下 EdgeOne 内容仅作历史/迁移
> 参考保留。另：测试数已从下文的 "18/18" 增长到 165（见 docs/VERIFY.md）。

`portal-v2` 曾部署到 **腾讯云 EdgeOne Pages**（global 区域，含中国节点）。
本文记录当时生效的部署方式与 EdgeOne 专属适配，供后续重部署/迁移参考。

## 0. 线上现状
- 生产地址：`https://re-fund-ai-nb2fljg2.edgeone.cool`
- 项目：`re-fund-ai`（Project ID `pages-nvxucfjjjmir`），区域 global
- 适配器：EdgeOne 自动用 `@edgeone/opennextjs-pages`（OpenNext）构建 Next.js 16 全栈
- `npm run build` ✅；`npx vitest run` 18/18 ✅

## 1. 生产环境变量（必填）
缺失会导致鉴权失败。**仅放 EdgeOne 项目环境变量，切勿提交进仓库或内联进 bundle。**

| 变量 | 说明 |
|---|---|
| `APP_PASSWORD` | 门户共享登录口令（替换 dev 默认 `demo1234`）|
| `AUTH_SECRET` | 会话 Cookie 的 HMAC 签名密钥，任意长随机串：`node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` |

设置方式（项目已 link 后）：
```bash
edgeone pages env set APP_PASSWORD '<你的口令>'
edgeone pages env set AUTH_SECRET  '<随机串>'
edgeone pages env ls            # 核对
```

## 2. CLI 部署（实际采用）
```bash
edgeone login                   # 登录腾讯账号（一次即可）
edgeone whoami                  # 确认账号
cd RE-Fund-AI/portal-v2
edgeone pages deploy -n re-fund-ai -e production -a global
# 自动：npm install → next build（OpenNext）→ 编译边缘函数 → 上传 → 生效
```
- `-n` 创建/更新同名项目；`-e production`；`-a global`（含中国节点，可能需域名备案）。
- 预览环境：`-e preview`，产出带 `eo_token` 的临时 URL。

## 3. EdgeOne 专属适配（关键！换平台/升级时务必检查）
1. **中间件文件名**：Next.js 16 起拦截器约定为 `proxy.ts`（导出 `proxy`），旧 `middleware.ts` 仅本地兼容；
   **EdgeOne 的 OpenNext 只识别 `proxy.ts`**，用旧名会导致线上拦截器完全不生效。
2. **路由运行时**：5 个 `app/**/route.ts` 用 `runtime = "edge"`。EdgeOne 的 `runtime="nodejs"`
   云函数**读不到 POST 请求体**（`request.json()` 为空，登录永远失败）。本应用请求路径已边缘安全
   （Web Crypto，无 Node-only 依赖），故全部走 edge。
3. **环境变量注入范围**：EdgeOne 把运行时 env 注入给 **SSR 页面 / API 路由函数**，
   但**不注入给中间件边缘函数**。因此：
   - 中间件（`proxy.ts`）只做 **cookie 存在性**的粗粒度门禁，不读密钥；
   - 真正的 HMAC 会话校验下沉到**页面与 API 路由**（见 `lib/auth-server.ts` 的 `isAuthenticated()`），
     它们能读到 `AUTH_SECRET`，拒绝伪造/无效会话；
   - compute 黑匣子接口单独加 `isAuthenticated()` 防线。
   > 切勿用 `next.config` 的 `env` 或 `.env*` 把密钥内联进 bundle 来「绕过」——那会把签名密钥烤进部署产物。

## 4. 备选：Vercel（对 Next 16 原生最稳）
```bash
vercel login
cd RE-Fund-AI/portal-v2
vercel deploy --prod
# Settings → Environment Variables 添加 APP_PASSWORD / AUTH_SECRET
```
Vercel 原生支持 `runtime="nodejs"` 与 `middleware.ts` 且中间件能读 env，故 §3 的适配在 Vercel 上非必需。

## 5. 上线后自检（已验证全过）
- 未登录访问任意页面 → 跳 `/login`；未登录 API → 401。
- 用 `APP_PASSWORD` 登录 → 门户列出 3 模型 → 工作台实时测算。
- **伪造 cookie**（`rf_session=garbage`）→ API 401、页面跳登录（密码学校验生效）。
- 浏览器下发 JS 中**无** `compute` 公式源码（黑匣子成立）。

## 6. Phase 1 · 公司智能尽调（2026-06）
- 后端：`research-backend/` 独立部署（见 `research-backend/DEPLOY.md`），EdgeOne 不承载长任务。
- portal 新增 env（与既有 APP_PASSWORD/AUTH_SECRET 并列，仅平台环境变量）：
  ```bash
  edgeone pages env set RESEARCH_BACKEND_URL https://<backend-host>
  edgeone pages env set BACKEND_API_KEY <与后端一致的随机串>
  edgeone pages deploy -n re-fund-ai -e production -a global
  ```
- 上线自检追加：登录 → 首页见「公司智能尽调」卡片 → 发起一单 → 进度推进 → A4 报告可打印；
  未登录直接 GET /api/diligence/jobs → 401。
