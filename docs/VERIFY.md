# RE-Fund-AI v2 — 测试验证（Codex CLI）+ 系统调试

**验证 Agent**: Codex CLI（`codex exec -s read-only`，model `gpt-5.5`）· 只读审阅，不改文件。
**自动门禁**: `npm run build` ✅ · `npx vitest run` 18/18 ✅ · TypeScript ✅。

## 环境修复（验证前置）
- Codex 0.121.0 + ChatGPT 账号无法使用任何可选模型（`gpt-5.5` 需更新版、`gpt-5*` 在 ChatGPT 账号不受支持）。
  → 升级 `@openai/codex` 至 **0.135.0**，配置默认 `gpt-5.5` 即可运行。
- 磁盘曾 100% 满（npm 缓存 3.8G + portal-v2 半装）：清缓存 + portal-v2 软链复用 v1 `node_modules`（turbopack root 上移一级）。

## Codex 审阅发现与处置
| 严重度 | 问题 | 文件 | 处置 |
|---|---|---|---|
| 高 | 生产缺 env 时退回公开默认密钥/口令，会话可伪造 | `lib/auth.ts` | ✅ 生产缺 `AUTH_SECRET`/`APP_PASSWORD` 直接抛错；默认值仅 dev |
| 中 | `from` 参数开放重定向 | `app/login/page.tsx` | ✅ 仅允许同源相对路径（拒 `//` 与带 scheme）|
| 中 | 切换模型未重置客户端状态 | `app/models/[modelId]/page.tsx` | ✅ `<ModelWorkbench key={meta.id}>` 重挂载 |
| 中 | `z.coerce.number` 把 `""`/null 静默成 0 | `lib/engine/validate.ts` | ✅ 预处理空值→未提供（走默认）+ `.finite()` |
| 低 | 开关无 aria | `components/ModelWorkbench.tsx` | ✅ `role=switch` + `aria-checked` + `aria-label` |
| 低 | 数组下标作 React key（敏感性卡）| `components/ModelWorkbench.tsx` | ✅ 改用 `g.title` |
| 低 | 无 `eslint.config.*`，`npm run lint` 失败 | `eslint.config.mjs` | ⚠️ 受 config-protection 钩子保护未加；不影响 build/部署，后续补 flat config |

## 自查发现（视觉走查）
- **Hero KPI 选错**：`"unlevered_irr".includes("levered")` 为真，导致头条误显示「无杠杆」。
  → 改为正则 `/(^|_)levered/`，头条正确显示「杠杆 IRR」。已在浏览器确认。

Codex 结论：前端确经 `/api/models/[id]/compute` 调服务端黑匣子，`compute` 未被客户端导入——**黑匣子约束成立**。
