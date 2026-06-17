# 多账号 + 并发 Implementation Plan

> 诉求：支持 2-3 个不同密码各自登录、3 人同时在线不互相踢；研究任务 3 路并行（而非排队）。
> 诊断：① 鉴权本就无状态 HMAC，多会话本来并发、不存在踢人——只是现在只认单一 `APP_PASSWORD`。② 真正的单用户瓶颈是 `JobQueue` 单飞（一次只跑一个任务）。
> 方案：A 多凭据（多密码，自动标签 用户A/B/C，登录后显示）；B 队列并发 N（默认 3）。

**约定**：portal cwd=`portal-v2/`，后端 cwd=`research-backend/`，git 用 `-C` 绝对路径，TDD，每任务 commit。

---

### Task 1: portal 多凭据鉴权

**Files:**
- Modify: `portal-v2/lib/auth.ts`
- Modify: `portal-v2/app/api/auth/login/route.ts`
- Modify: `portal-v2/lib/auth-server.ts`（加 sessionUser）
- Test: `portal-v2/__tests__/auth-multi.test.ts`（若项目测试目录是 `tests/`，放 `portal-v2/tests/auth-multi.test.ts`——实现者按现有测试目录约定放置）

- [ ] **Step 1: 写失败测试**（vitest；用 `vi.stubEnv` 注入 env）

```ts
import { afterEach, describe, expect, it, vi } from "vitest";
import { checkPassword, createToken, verifyToken, userFromToken } from "@/lib/auth";

afterEach(() => vi.unstubAllEnvs());

describe("多凭据 checkPassword", () => {
  it("APP_PASSWORDS 多密码各自匹配，返回自动标签", () => {
    vi.stubEnv("APP_PASSWORDS", "pwA\npwB\npwC");
    expect(checkPassword("pwA")).toBe("用户A");
    expect(checkPassword("pwB")).toBe("用户B");
    expect(checkPassword("pwC")).toBe("用户C");
    expect(checkPassword("nope")).toBeNull();
    expect(checkPassword("")).toBeNull();
  });
  it("逗号分隔也支持", () => {
    vi.stubEnv("APP_PASSWORDS", "p1, p2 ,p3");
    expect(checkPassword("p2")).toBe("用户B");
  });
  it("向后兼容单 APP_PASSWORD", () => {
    vi.stubEnv("APP_PASSWORD", "solo");
    expect(checkPassword("solo")).toBe("用户A");
  });
  it("两者并存时取并集且不重复", () => {
    vi.stubEnv("APP_PASSWORDS", "pwA\npwB");
    vi.stubEnv("APP_PASSWORD", "pwA"); // 已存在，不重复
    expect(checkPassword("pwA")).toBe("用户A");
    expect(checkPassword("pwB")).toBe("用户B");
  });
});

describe("token 携带用户标签 + 并发", () => {
  it("createToken 写入标签，verifyToken 通过，userFromToken 取出", async () => {
    vi.stubEnv("AUTH_SECRET", "s".repeat(40));
    const tA = await createToken("用户A");
    const tB = await createToken("用户B");
    expect(await verifyToken(tA)).toBe(true);
    expect(await verifyToken(tB)).toBe(true); // 两 token 同时有效（无状态，互不踢）
    expect(userFromToken(tA)).toBe("用户A");
    expect(userFromToken(tB)).toBe("用户B");
  });
  it("伪造/篡改 token 验签失败", async () => {
    vi.stubEnv("AUTH_SECRET", "s".repeat(40));
    const t = await createToken("用户A");
    expect(await verifyToken(t.slice(0, -2) + "xx")).toBe(false);
    expect(userFromToken("garbage")).toBeNull();
  });
});
```

- [ ] **Step 2: 验证失败** — `cd portal-v2 && npx vitest run auth-multi` → FAIL

- [ ] **Step 3: 改 `lib/auth.ts`** —— 替换 `appPassword()` 与 `checkPassword`，扩展 `createToken`，新增 `userFromToken`：

```ts
export interface Credential { label: string; password: string }

function labelFor(i: number): string {
  return `用户${String.fromCharCode(65 + i)}`; // 用户A / 用户B / …（超过 26 个回落到 用户${i+1}）
}

function credentials(): Credential[] {
  const list: Credential[] = [];
  const raw = process.env.APP_PASSWORDS;
  if (raw) {
    raw.split(/[\n,]/).map((s) => s.trim()).filter(Boolean).forEach((pw) => {
      if (!list.some((c) => c.password === pw)) list.push({ label: labelFor(list.length), password: pw });
    });
  }
  const single = process.env.APP_PASSWORD;
  if (single && !list.some((c) => c.password === single)) list.push({ label: labelFor(list.length), password: single });
  if (list.length) return list;
  if (IS_PROD) throw new Error("APP_PASSWORDS/APP_PASSWORD 未设置：生产环境必须配置访问口令。");
  return [{ label: labelFor(0), password: "demo1234" }];
}

/** 校验口令：命中返回该凭据的标签（如 用户A），未命中返回 null。 */
export function checkPassword(input: string): string | null {
  if (typeof input !== "string" || input.length === 0) return null;
  const hit = credentials().find((c) => c.password === input);
  return hit ? hit.label : null;
}
```

`createToken` 改为带 user：

```ts
export async function createToken(user: string): Promise<string> {
  const payload = JSON.stringify({ exp: Date.now() + TTL_SECONDS * 1000, u: user });
  const body = b64urlEncodeStr(payload);
  const sig = await hmac(body);
  return `${body}.${sig}`;
}
```

新增解码 + `userFromToken`（复用 verifyToken 里的 base64url 解码逻辑，抽一个内部 helper `decodeBody`）：

```ts
function decodeBody(body: string): Record<string, unknown> | null {
  try {
    return JSON.parse(
      new TextDecoder().decode(
        Uint8Array.from(atob(body.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)),
      ),
    ) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** 从 token 取用户标签（仅解析，不验签；调用方应先 verifyToken）。 */
export function userFromToken(token: string | undefined | null): string | null {
  if (!token) return null;
  const body = token.split(".")[0];
  const j = body ? decodeBody(body) : null;
  return j && typeof j.u === "string" ? j.u : null;
}
```

并把 `verifyToken` 内联的解码替换为复用 `decodeBody`（保持原 exp 校验逻辑：`const j = decodeBody(body); return !!j && typeof j.exp === "number" && j.exp > Date.now();`）。删除旧 `appPassword()`。

- [ ] **Step 4: 改 `app/api/auth/login/route.ts`** —— checkPassword 现返回标签：

```ts
export async function POST(request: NextRequest) {
  const password = await readPassword(request);
  const user = checkPassword(password);
  if (!user) {
    return Response.json({ error: "口令错误" }, { status: 401 });
  }
  const token = await createToken(user);
  const c = await cookies();
  c.set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: SESSION_TTL_SECONDS });
  return Response.json({ ok: true, user });
}
```

- [ ] **Step 5: 改 `lib/auth-server.ts`** —— 加 `sessionUser()`（验签后取标签）：

```ts
import { cookies } from "next/headers";
import { verifyToken, userFromToken, SESSION_COOKIE } from "./auth";

export async function isAuthenticated(): Promise<boolean> {
  const c = await cookies();
  return verifyToken(c.get(SESSION_COOKIE)?.value);
}

export async function sessionUser(): Promise<string | null> {
  const c = await cookies();
  const token = c.get(SESSION_COOKIE)?.value;
  if (!(await verifyToken(token))) return null;
  return userFromToken(token);
}
```

（保留 isAuthenticated 原有实现，仅新增 sessionUser 与 import。）

- [ ] **Step 6: 验证** — `npx vitest run`（auth-multi 全过 + 既有测试保持绿）+ `APP_PASSWORD=x AUTH_SECRET=y npm run build`（tsc 干净）。若既有测试断言 `checkPassword` 返回布尔，最小改为按标签断言。

- [ ] **Step 7: Commit**

```bash
git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI add portal-v2/lib/auth.ts portal-v2/app/api/auth/login/route.ts portal-v2/lib/auth-server.ts portal-v2/__tests__/auth-multi.test.ts portal-v2/tests/auth-multi.test.ts 2>/dev/null
git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI commit -m "feat(auth): multi-credential login (APP_PASSWORDS) with per-user label; concurrent stateless sessions"
```

---

### Task 2: portal 头部显示登录用户

**Files:**
- Modify: `portal-v2/app/page.tsx`（首页 header 显示当前用户标签）

- [ ] **Step 1: 在首页注入 sessionUser**：home 页已是 async 且调用 isAuthenticated。读取标签并在 header 的 `<LogoutButton />` 旁显示。先 `import { isAuthenticated, sessionUser } from "@/lib/auth-server";`，在 `if (!(await isAuthenticated())) redirect("/login");` 后加 `const user = await sessionUser();`，并在 header 右侧「黑匣子在线」徽标后、`<LogoutButton />` 前插入：

```tsx
            {user && <span style={{ fontSize: 12, color: "var(--muted)" }}>{user}</span>}
```

- [ ] **Step 2: 验证** — `npm run build` 通过。

- [ ] **Step 3: Commit**

```bash
git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI add portal-v2/app/page.tsx
git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI commit -m "feat(portal): show logged-in user label in header"
```

---

### Task 3: 后端任务队列并发 N

**Files:**
- Modify: `research-backend/src/queue.ts`
- Modify: `research-backend/src/config.ts`（jobConcurrency）
- Modify: `research-backend/src/index.ts`（传入并发度 + 启动日志）
- Modify: `research-backend/tests/queue.test.ts`（并发用例）
- Modify: `research-backend/.env.example`（JOB_CONCURRENCY 注释）

- [ ] **Step 1: 在 `tests/queue.test.ts` 追加并发用例**

```ts
import { describe, expect, it } from "vitest";
import { JobQueue } from "../src/queue";
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("JobQueue 并发", () => {
  it("concurrency=2 时两任务并行，第三个等待", async () => {
    const started: string[] = [];
    const releases: Record<string, () => void> = {};
    const q = new JobQueue(async (id) => { started.push(id); await new Promise<void>((r) => { releases[id] = r; }); }, 2);
    q.enqueue("a"); q.enqueue("b"); q.enqueue("c");
    await tick(); await tick();
    expect(started).toEqual(["a", "b"]); // c 等待
    releases["a"]();
    await tick(); await tick();
    expect(started).toEqual(["a", "b", "c"]); // a 完成后 c 启动
    releases["b"](); releases["c"]();
  });
  it("默认并发=1 时严格串行（兼容旧行为）", async () => {
    const started: string[] = [];
    const releases: Record<string, () => void> = {};
    const q = new JobQueue(async (id) => { started.push(id); await new Promise<void>((r) => { releases[id] = r; }); }, 1);
    q.enqueue("a"); q.enqueue("b");
    await tick(); await tick();
    expect(started).toEqual(["a"]);
    releases["a"](); await tick(); await tick();
    expect(started).toEqual(["a", "b"]); releases["b"]();
  });
});
```

（保留原有 queue 测试；若原测试 `new JobQueue(fn)` 不传并发度，默认应仍为 1，兼容。）

- [ ] **Step 2: 验证失败** — `cd research-backend && npx vitest run queue` → 新并发用例 FAIL

- [ ] **Step 3: 改 `src/queue.ts`** 为多并发：

```ts
export class JobQueue {
  private q: string[] = [];
  private active = 0;

  constructor(private runner: (jobId: string) => Promise<void>, private concurrency = 1) {
    if (this.concurrency < 1) this.concurrency = 1;
  }

  enqueue(jobId: string): void {
    this.q.push(jobId);
    this.pump();
  }

  private pump(): void {
    while (this.active < this.concurrency && this.q.length > 0) {
      const id = this.q.shift() as string;
      this.active++;
      this.runner(id)
        .catch(() => { /* runner 自行落库错误；此处仅保证队列继续 */ })
        .finally(() => { this.active--; this.pump(); });
    }
  }
}
```

- [ ] **Step 4: 改 `src/config.ts`** —— 加 `jobConcurrency`：在 Config 接口加 `jobConcurrency: number;`，在返回对象加 `jobConcurrency: Math.max(1, Number(env.JOB_CONCURRENCY ?? 3)),`。

- [ ] **Step 5: 改 `src/index.ts`** —— `const queue = new JobQueue((jobId) => runJob(...), config.jobConcurrency);`，并在启动日志追加 `· concurrency=${config.jobConcurrency}`。

- [ ] **Step 6: 改 `.env.example`** 加：`# 同时并行运行的研究任务数（默认 3）\nJOB_CONCURRENCY=3`

- [ ] **Step 7: 验证** — `npx vitest run`（queue 并发用例 + 全量保持绿）+ `npm run build`（tsc 干净）。

- [ ] **Step 8: Commit**

```bash
git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI add research-backend/src/queue.ts research-backend/src/config.ts research-backend/src/index.ts research-backend/tests/queue.test.ts research-backend/.env.example
git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI commit -m "feat(backend): configurable JobQueue concurrency (JOB_CONCURRENCY, default 3)"
```

---

### Task 4: 上线 + 验证 3 并发

> 部署形态同前：本机后端 + cloudflared 隧道 + EdgeOne portal。

- [ ] **Step 1: 后端 .env 加 `JOB_CONCURRENCY=3`，重启后端**（启动日志应显示 `concurrency=3`），起隧道拿新 URL。
- [ ] **Step 2: EdgeOne 设 `APP_PASSWORDS`**（3 个密码，换行或逗号分隔；保留或替换旧 APP_PASSWORD）：
  ```bash
  edgeone pages env set APP_PASSWORDS "<pwA>,<pwB>,<pwC>"
  edgeone pages env set RESEARCH_BACKEND_URL "<新隧道URL>"
  edgeone pages deploy -n re-fund-ai -e production -a global
  ```
- [ ] **Step 3: 公网验证** — 3 个密码分别登录（3 个 cookie jar）都 200 且 `user` 各不同；3 个 jar 同时访问受保护接口都 200（互不踢）；几乎同时发 3 个研究任务，确认三者同时 `running`（而非两个 queued）。
- [ ] **Step 4: 收尾** — OSStack 卡 done；更新 `docs/DEPLOY.md`（APP_PASSWORDS / JOB_CONCURRENCY 说明）与 memory；`git push origin main`。

---

## Self-Review
- 多账号：APP_PASSWORDS 多密码、自动标签、向后兼容单口令、token 带标签、并发会话天然支持（无状态）。✅
- 并发：JobQueue 可配并发、默认 3、保留串行兼容、index/config 接线。✅
- 安全：verifyToken 仍只认签名+exp（标签仅展示）；伪造 token 用例覆盖。✅
- 无占位符；checkPassword 签名 boolean→string|null 的调用方仅 login route，已同改。
