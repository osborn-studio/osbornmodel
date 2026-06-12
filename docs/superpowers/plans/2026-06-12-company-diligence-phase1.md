# 公司智能尽调（Phase 1）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 RE-Fund-AI 上新增「公司智能尽调」：输入公司名 → 后端研究 Agent 联网检索 → 7 段模板起草 → 第二模型交叉校验 → A4 可打印 HTML 报告；portal-v2 新增 /diligence 工作台与首页入口。

**Architecture:** 新建独立长任务后端 `research-backend/`（Node 22 + Hono + better-sqlite3，进程内 FIFO 队列，bearer key 鉴权），LLM/搜索走 provider 无关适配层（anthropic / openai-compat / tavily / mock）。portal-v2（EdgeOne edge runtime）通过服务端代理路由转发，浏览器不直连后端。

**Tech Stack:** TypeScript strict、Hono、better-sqlite3、vitest、Next.js 16 App Router（现有）、tsx 运行时。

**Spec:** `docs/superpowers/specs/2026-06-12-company-diligence-design.md`

**约定：** 所有命令在 `RE-Fund-AI/` 仓库内执行；后端命令默认 cwd = `research-backend/`，portal 命令默认 cwd = `portal-v2/`。每个任务以 commit 结束。

---

## 文件结构总览

```
research-backend/                    # 新建
  package.json  tsconfig.json  vitest.config.ts  .env.example  Dockerfile  DEPLOY.md
  src/
    config.ts          env 解析与校验
    db.ts              SQLite（jobs/sections/reports）
    queue.ts           进程内 FIFO 队列（并发 1）
    routes.ts          Hono API（bearer 鉴权）
    index.ts           入口（装配 + 启动 + 中断恢复）
    providers/
      types.ts         LlmProvider / SearchProvider / Citation / SearchResult
      mock.ts          规则回放 mock（测试/无 key 开发）
      anthropic.ts     Claude messages + 原生 web_search
      openai-compat.ts OpenAI 形 chat/completions（OpenAI/DeepSeek 等）
      tavily.ts        Tavily 搜索
      router.ts        按 config 构建 provider
    pipeline/
      sections.ts      7 段研究模板 + buildPlan
      json.ts          parseJsonLoose
      entity.ts        阶段1 实体确认
      research.ts      阶段3 分段检索→起草
      verify.ts        阶段4 交叉校验
      report.ts        阶段5 A4 HTML 汇编
      run.ts           编排（降级/重试/超时/进度）
  tests/ *.test.ts     各模块 + 全链路集成

portal-v2/                           # 增量
  lib/backend-proxy.ts               服务端代理 helper
  app/api/diligence/jobs/route.ts                GET 列表 / POST 创建
  app/api/diligence/jobs/[jobId]/route.ts        GET 状态
  app/api/diligence/jobs/[jobId]/report/route.ts GET 报告 HTML
  app/diligence/page.tsx             工作台页（服务端鉴权）
  app/diligence/[jobId]/page.tsx     报告页
  components/DiligencePanel.tsx      表单 + 任务列表 + 轮询（client）
  components/ReportViewer.tsx        报告 iframe + 打印（client）
  app/page.tsx                       修改：网格内插入尽调入口卡片
  tests/diligence-proxy.test.ts      代理 helper 测试

docs/PHASE1_DILIGENCE_PLAN.md        OSStack 生命周期看板镜像
```

---

### Task 1: 脚手架 research-backend

**Files:**
- Create: `research-backend/package.json`、`research-backend/tsconfig.json`、`research-backend/vitest.config.ts`、`research-backend/.env.example`、`research-backend/.gitignore`、`research-backend/tests/smoke.test.ts`

- [ ] **Step 1: 创建 package.json**

```json
{
  "name": "re-fund-ai-research-backend",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "tsx watch src/index.ts",
    "start": "tsx src/index.ts",
    "build": "tsc --noEmit",
    "test": "vitest run"
  },
  "dependencies": {
    "@hono/node-server": "^1.13.0",
    "better-sqlite3": "^12.0.0",
    "hono": "^4.6.0",
    "tsx": "^4.19.0"
  },
  "devDependencies": {
    "@types/better-sqlite3": "^7.6.0",
    "@types/node": "^22.0.0",
    "typescript": "^5.6.0",
    "vitest": "^3.0.0"
  }
}
```

- [ ] **Step 2: 创建 tsconfig.json**

```json
{
  "compilerOptions": {
    "target": "ES2023",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "skipLibCheck": true,
    "esModuleInterop": true,
    "forceConsistentCasingInFileNames": true,
    "types": ["node"],
    "noEmit": true
  },
  "include": ["src", "tests"]
}
```

- [ ] **Step 3: 创建 vitest.config.ts**

```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["tests/**/*.test.ts"], environment: "node" },
});
```

- [ ] **Step 4: 创建 .env.example**

```bash
# 后端监听端口
PORT=8990
# portal → 后端的共享密钥（必填；与 EdgeOne 侧 BACKEND_API_KEY 一致）
BACKEND_API_KEY=replace-with-long-random-string
# SQLite 路径
DB_PATH=./data/research.db
# 任务硬超时（毫秒，默认 30 分钟）
JOB_TIMEOUT_MS=1800000

# 主研究模型：anthropic | openai-compat | mock
PRIMARY_PROVIDER=anthropic
PRIMARY_API_KEY=
PRIMARY_MODEL=claude-sonnet-4-6
# openai-compat 时必看：如 https://api.deepseek.com 或 https://api.openai.com/v1
PRIMARY_BASE_URL=

# 交叉校验模型（建议与 PRIMARY 异厂）
VERIFIER_PROVIDER=openai-compat
VERIFIER_API_KEY=
VERIFIER_MODEL=deepseek-chat
VERIFIER_BASE_URL=https://api.deepseek.com

# 搜索（PRIMARY 非 anthropic 时必配）：tavily | mock | none
SEARCH_PROVIDER=tavily
SEARCH_API_KEY=
```

- [ ] **Step 5: 创建 .gitignore**

```
node_modules
data/
.env
.env.*
!.env.example
```

- [ ] **Step 6: 写冒烟测试 `tests/smoke.test.ts`**

```ts
import { describe, expect, it } from "vitest";

describe("scaffold", () => {
  it("runs tests", () => {
    expect(1 + 1).toBe(2);
  });
});
```

- [ ] **Step 7: 安装依赖并验证**

Run: `cd research-backend && npm install && npm test`
Expected: 1 passed

- [ ] **Step 8: Commit**

```bash
git add research-backend
git commit -m "chore(backend): scaffold research-backend (hono + sqlite + vitest)"
```

---

### Task 2: config.ts（环境变量解析）

**Files:**
- Create: `research-backend/src/config.ts`
- Test: `research-backend/tests/config.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";

const base = { BACKEND_API_KEY: "k", PRIMARY_PROVIDER: "mock", VERIFIER_PROVIDER: "mock", SEARCH_PROVIDER: "mock" };

describe("loadConfig", () => {
  it("缺 BACKEND_API_KEY 时抛错", () => {
    expect(() => loadConfig({})).toThrow(/BACKEND_API_KEY/);
  });
  it("默认值正确", () => {
    const c = loadConfig({ ...base });
    expect(c.port).toBe(8990);
    expect(c.jobTimeoutMs).toBe(1800000);
    expect(c.dbPath).toBe("./data/research.db");
    expect(c.primary.provider).toBe("mock");
  });
  it("非 mock provider 缺 key 时抛错", () => {
    expect(() => loadConfig({ ...base, PRIMARY_PROVIDER: "anthropic" })).toThrow(/PRIMARY_API_KEY/);
    expect(() => loadConfig({ ...base, SEARCH_PROVIDER: "tavily" })).toThrow(/SEARCH_API_KEY/);
  });
  it("读取自定义值", () => {
    const c = loadConfig({ ...base, PORT: "9001", PRIMARY_PROVIDER: "openai-compat", PRIMARY_API_KEY: "x", PRIMARY_BASE_URL: "https://api.deepseek.com", PRIMARY_MODEL: "deepseek-chat" });
    expect(c.port).toBe(9001);
    expect(c.primary).toEqual({ provider: "openai-compat", apiKey: "x", baseUrl: "https://api.deepseek.com", model: "deepseek-chat" });
  });
});
```

- [ ] **Step 2: 验证失败**

Run: `npm test -- config`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现 `src/config.ts`**

```ts
export interface ProviderConfig {
  provider: string;
  apiKey: string;
  baseUrl?: string;
  model: string;
}

export interface Config {
  port: number;
  backendApiKey: string;
  dbPath: string;
  jobTimeoutMs: number;
  primary: ProviderConfig;
  verifier: ProviderConfig;
  search: { provider: string; apiKey: string };
}

type Env = Record<string, string | undefined>;

export function loadConfig(env: Env = process.env): Config {
  const backendApiKey = env.BACKEND_API_KEY;
  if (!backendApiKey) throw new Error("缺少环境变量 BACKEND_API_KEY");

  const provider = (prefix: string, defModel: string): ProviderConfig => ({
    provider: env[`${prefix}_PROVIDER`] ?? "mock",
    apiKey: env[`${prefix}_API_KEY`] ?? "",
    baseUrl: env[`${prefix}_BASE_URL`] || undefined,
    model: env[`${prefix}_MODEL`] ?? defModel,
  });

  const cfg: Config = {
    port: Number(env.PORT ?? 8990),
    backendApiKey,
    dbPath: env.DB_PATH ?? "./data/research.db",
    jobTimeoutMs: Number(env.JOB_TIMEOUT_MS ?? 30 * 60_000),
    primary: provider("PRIMARY", "claude-sonnet-4-6"),
    verifier: provider("VERIFIER", "deepseek-chat"),
    search: { provider: env.SEARCH_PROVIDER ?? "none", apiKey: env.SEARCH_API_KEY ?? "" },
  };

  for (const [name, p] of [["PRIMARY", cfg.primary], ["VERIFIER", cfg.verifier]] as const) {
    if (p.provider !== "mock" && !p.apiKey) throw new Error(`${name}_PROVIDER=${p.provider} 需要 ${name}_API_KEY`);
  }
  if (!["none", "mock"].includes(cfg.search.provider) && !cfg.search.apiKey) {
    throw new Error(`SEARCH_PROVIDER=${cfg.search.provider} 需要 SEARCH_API_KEY`);
  }
  return cfg;
}
```

- [ ] **Step 4: 验证通过**

Run: `npm test -- config`
Expected: 4 passed

- [ ] **Step 5: Commit**

```bash
git add research-backend/src/config.ts research-backend/tests/config.test.ts
git commit -m "feat(backend): env config loader with provider validation"
```

---

### Task 3: provider 接口 + mock 实现

**Files:**
- Create: `research-backend/src/providers/types.ts`、`research-backend/src/providers/mock.ts`
- Test: `research-backend/tests/mock-provider.test.ts`

- [ ] **Step 1: 创建 `src/providers/types.ts`**

```ts
export interface Citation {
  title: string;
  url: string;
}

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

export interface GenerateRequest {
  system?: string;
  prompt: string;
  maxTokens?: number;
}

export interface LlmProvider {
  name: string;
  generate(req: GenerateRequest): Promise<string>;
  /** 仅 anthropic 原生支持；其他 provider 由搜索适配层 + generate 组合 */
  generateWithSearch?(req: GenerateRequest): Promise<{ text: string; citations: Citation[] }>;
}

export interface SearchProvider {
  name: string;
  search(query: string, opts?: { maxResults?: number }): Promise<SearchResult[]>;
}
```

- [ ] **Step 2: 写失败测试 `tests/mock-provider.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { MockLlm, MockSearch } from "../src/providers/mock";

describe("MockLlm", () => {
  it("按子串规则路由回复", async () => {
    const llm = new MockLlm([{ match: "实体", reply: '{"a":1}' }], "fallback");
    expect(await llm.generate({ prompt: "请确认实体 X" })).toBe('{"a":1}');
    expect(await llm.generate({ prompt: "别的" })).toBe("fallback");
  });
  it("fail 规则抛错", async () => {
    const llm = new MockLlm([{ match: "炸", reply: "", fail: true }]);
    await expect(llm.generate({ prompt: "炸一下" })).rejects.toThrow(/mock 故障/);
  });
  it("generateWithSearch 返回 citations", async () => {
    const llm = new MockLlm([], "正文");
    const r = await llm.generateWithSearch({ prompt: "x" });
    expect(r.text).toBe("正文");
    expect(r.citations[0].url).toContain("http");
  });
  it("system 也参与匹配", async () => {
    const llm = new MockLlm([{ match: "复核员", reply: "ok" }]);
    expect(await llm.generate({ system: "你是复核员", prompt: "x" })).toBe("ok");
  });
});

describe("MockSearch", () => {
  it("返回固定结果", async () => {
    const s = new MockSearch([{ title: "t", url: "u", snippet: "s" }]);
    expect(await s.search("任意")).toEqual([{ title: "t", url: "u", snippet: "s" }]);
  });
});
```

- [ ] **Step 3: 验证失败**

Run: `npm test -- mock-provider`
Expected: FAIL

- [ ] **Step 4: 实现 `src/providers/mock.ts`**

```ts
import type { Citation, GenerateRequest, LlmProvider, SearchProvider, SearchResult } from "./types";

export interface MockRule {
  match: string | RegExp;
  reply: string;
  fail?: boolean;
}

export class MockLlm implements LlmProvider {
  name = "mock";
  calls: GenerateRequest[] = [];

  constructor(private rules: MockRule[] = [], private fallback = "（mock 回复）") {}

  private pick(req: GenerateRequest): string {
    const hay = `${req.system ?? ""}\n${req.prompt}`;
    for (const r of this.rules) {
      const hit = typeof r.match === "string" ? hay.includes(r.match) : r.match.test(hay);
      if (hit) {
        if (r.fail) throw new Error(`mock 故障: ${String(r.match)}`);
        return r.reply;
      }
    }
    return this.fallback;
  }

  async generate(req: GenerateRequest): Promise<string> {
    this.calls.push(req);
    return this.pick(req);
  }

  async generateWithSearch(req: GenerateRequest): Promise<{ text: string; citations: Citation[] }> {
    this.calls.push(req);
    return { text: this.pick(req), citations: [{ title: "mock 来源", url: "https://example.com/mock" }] };
  }
}

export class MockSearch implements SearchProvider {
  name = "mock";
  constructor(
    private results: SearchResult[] = [{ title: "示例结果", url: "https://example.com/a", snippet: "示例摘要" }],
  ) {}

  async search(): Promise<SearchResult[]> {
    return this.results;
  }
}
```

- [ ] **Step 5: 验证通过**

Run: `npm test -- mock-provider`
Expected: 5 passed

- [ ] **Step 6: Commit**

```bash
git add research-backend/src/providers research-backend/tests/mock-provider.test.ts
git commit -m "feat(backend): provider interfaces + mock implementations"
```

---

### Task 4: db.ts（SQLite 存储）

**Files:**
- Create: `research-backend/src/db.ts`
- Test: `research-backend/tests/db.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
import { describe, expect, it } from "vitest";
import { Db } from "../src/db";

describe("Db", () => {
  it("创建并读取 job", () => {
    const db = new Db(":memory:");
    const job = db.createJob("宁德时代", "关注产能");
    expect(job.id).toBeTruthy();
    expect(job.status).toBe("queued");
    const got = db.getJob(job.id)!;
    expect(got.company).toBe("宁德时代");
    expect(got.notes).toBe("关注产能");
  });
  it("updateJob 更新状态/阶段/进度/错误", () => {
    const db = new Db(":memory:");
    const job = db.createJob("A");
    db.updateJob(job.id, { status: "running", stage: "research", progress: 3 });
    const got = db.getJob(job.id)!;
    expect(got.status).toBe("running");
    expect(got.stage).toBe("research");
    expect(got.progress).toBe(3);
    db.updateJob(job.id, { status: "failed", error: "boom" });
    expect(db.getJob(job.id)!.error).toBe("boom");
  });
  it("listJobs 按时间倒序", () => {
    const db = new Db(":memory:");
    db.createJob("第一");
    db.createJob("第二");
    const list = db.listJobs();
    expect(list).toHaveLength(2);
  });
  it("sections 保存与读取（同 idx 覆盖）", () => {
    const db = new Db(":memory:");
    const job = db.createJob("A");
    db.saveSection({ job_id: job.id, idx: 1, title: "行业", draft_md: "草稿", verify_status: null, verify_notes: null, citations_json: "[]" });
    db.saveSection({ job_id: job.id, idx: 1, title: "行业", draft_md: "草稿v2", verify_status: "verified", verify_notes: "ok", citations_json: "[]" });
    const rows = db.listSections(job.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].draft_md).toBe("草稿v2");
    expect(rows[0].verify_status).toBe("verified");
  });
  it("报告保存与读取", () => {
    const db = new Db(":memory:");
    const job = db.createJob("A");
    expect(db.getReport(job.id)).toBeUndefined();
    db.saveReport(job.id, "<html>x</html>");
    expect(db.getReport(job.id)).toBe("<html>x</html>");
  });
  it("failInterrupted 把 queued/running 标为 failed", () => {
    const db = new Db(":memory:");
    const a = db.createJob("A");
    const b = db.createJob("B");
    db.updateJob(b.id, { status: "running" });
    const c = db.createJob("C");
    db.updateJob(c.id, { status: "done" });
    db.failInterrupted();
    expect(db.getJob(a.id)!.status).toBe("failed");
    expect(db.getJob(b.id)!.status).toBe("failed");
    expect(db.getJob(c.id)!.status).toBe("done");
  });
});
```

- [ ] **Step 2: 验证失败**

Run: `npm test -- db`
Expected: FAIL

- [ ] **Step 3: 实现 `src/db.ts`**

```ts
import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

export type JobStatus = "queued" | "running" | "done" | "failed";

export interface JobRow {
  id: string;
  company: string;
  notes: string | null;
  status: JobStatus;
  stage: string | null;
  progress: number;
  error: string | null;
  created_at: string;
  updated_at: string;
}

export interface SectionRow {
  job_id: string;
  idx: number;
  title: string;
  draft_md: string | null;
  verify_status: string | null;
  verify_notes: string | null;
  citations_json: string;
}

export class Db {
  private d: Database.Database;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.d = new Database(path);
    this.d.pragma("journal_mode = WAL");
    this.d.exec(`
      CREATE TABLE IF NOT EXISTS jobs (
        id TEXT PRIMARY KEY,
        company TEXT NOT NULL,
        notes TEXT,
        status TEXT NOT NULL DEFAULT 'queued',
        stage TEXT,
        progress INTEGER NOT NULL DEFAULT 0,
        error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sections (
        job_id TEXT NOT NULL,
        idx INTEGER NOT NULL,
        title TEXT NOT NULL,
        draft_md TEXT,
        verify_status TEXT,
        verify_notes TEXT,
        citations_json TEXT NOT NULL DEFAULT '[]',
        PRIMARY KEY (job_id, idx)
      );
      CREATE TABLE IF NOT EXISTS reports (
        job_id TEXT PRIMARY KEY,
        html TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
  }

  createJob(company: string, notes?: string): JobRow {
    const now = new Date().toISOString();
    const row: JobRow = {
      id: randomUUID(), company, notes: notes ?? null,
      status: "queued", stage: null, progress: 0, error: null,
      created_at: now, updated_at: now,
    };
    this.d.prepare(
      `INSERT INTO jobs (id, company, notes, status, stage, progress, error, created_at, updated_at)
       VALUES (@id, @company, @notes, @status, @stage, @progress, @error, @created_at, @updated_at)`,
    ).run(row);
    return row;
  }

  getJob(id: string): JobRow | undefined {
    return this.d.prepare("SELECT * FROM jobs WHERE id = ?").get(id) as JobRow | undefined;
  }

  listJobs(limit = 50): JobRow[] {
    return this.d.prepare("SELECT * FROM jobs ORDER BY created_at DESC, id DESC LIMIT ?").all(limit) as JobRow[];
  }

  updateJob(id: string, patch: Partial<Pick<JobRow, "status" | "stage" | "progress" | "error">>): void {
    const cur = this.getJob(id);
    if (!cur) return;
    const next = { ...cur, ...patch, updated_at: new Date().toISOString() };
    this.d.prepare(
      "UPDATE jobs SET status=@status, stage=@stage, progress=@progress, error=@error, updated_at=@updated_at WHERE id=@id",
    ).run(next);
  }

  saveSection(s: SectionRow): void {
    this.d.prepare(
      `INSERT INTO sections (job_id, idx, title, draft_md, verify_status, verify_notes, citations_json)
       VALUES (@job_id, @idx, @title, @draft_md, @verify_status, @verify_notes, @citations_json)
       ON CONFLICT(job_id, idx) DO UPDATE SET
         title=@title, draft_md=@draft_md, verify_status=@verify_status,
         verify_notes=@verify_notes, citations_json=@citations_json`,
    ).run(s);
  }

  listSections(jobId: string): SectionRow[] {
    return this.d.prepare("SELECT * FROM sections WHERE job_id = ? ORDER BY idx").all(jobId) as SectionRow[];
  }

  saveReport(jobId: string, html: string): void {
    this.d.prepare(
      `INSERT INTO reports (job_id, html, created_at) VALUES (?, ?, ?)
       ON CONFLICT(job_id) DO UPDATE SET html=excluded.html, created_at=excluded.created_at`,
    ).run(jobId, html, new Date().toISOString());
  }

  getReport(jobId: string): string | undefined {
    const row = this.d.prepare("SELECT html FROM reports WHERE job_id = ?").get(jobId) as { html: string } | undefined;
    return row?.html;
  }

  /** 服务重启时调用：中断态任务直接判失败（用户可重新提交） */
  failInterrupted(): void {
    this.d.prepare(
      "UPDATE jobs SET status='failed', error='服务重启，任务中断，请重新提交', updated_at=? WHERE status IN ('queued','running')",
    ).run(new Date().toISOString());
  }
}
```

- [ ] **Step 4: 验证通过**

Run: `npm test -- db`
Expected: 6 passed

- [ ] **Step 5: Commit**

```bash
git add research-backend/src/db.ts research-backend/tests/db.test.ts
git commit -m "feat(backend): sqlite storage for jobs/sections/reports"
```

---

### Task 5: 7 段研究模板（sections.ts）

**Files:**
- Create: `research-backend/src/pipeline/sections.ts`
- Test: `research-backend/tests/sections.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
import { describe, expect, it } from "vitest";
import { buildPlan, SECTION_TEMPLATES } from "../src/pipeline/sections";

describe("SECTION_TEMPLATES", () => {
  it("正好 7 段且 idx 连续", () => {
    expect(SECTION_TEMPLATES).toHaveLength(7);
    expect(SECTION_TEMPLATES.map((t) => t.idx)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
  it("覆盖需求 #1 的关键词", () => {
    const all = SECTION_TEMPLATES.map((t) => t.title + t.focus).join("");
    for (const kw of ["行业", "竞争", "业务模式", "客户", "合作伙伴", "供应商", "股东"]) {
      expect(all).toContain(kw);
    }
  });
});

describe("buildPlan", () => {
  it("非制造业不含产能要点", () => {
    const plan = buildPlan("某咨询公司", false);
    expect(plan).toHaveLength(7);
    expect(plan[0].brief).not.toContain("产能利用率");
  });
  it("制造业第 1 段追加产能/供需/价格要点", () => {
    const plan = buildPlan("某电池厂", true);
    expect(plan[0].brief).toContain("产能利用率");
    expect(plan[0].brief).toContain("价格走势");
  });
  it("queries 内嵌公司名", () => {
    const plan = buildPlan("宁德时代", true);
    for (const p of plan) {
      expect(p.queries.length).toBeGreaterThan(0);
      expect(p.queries.join("")).toContain("宁德时代");
    }
  });
});
```

- [ ] **Step 2: 验证失败**

Run: `npm test -- sections`
Expected: FAIL

- [ ] **Step 3: 实现 `src/pipeline/sections.ts`**

```ts
export interface SectionTemplate {
  idx: number;
  title: string;
  focus: string;
  manufacturingExtra?: string;
  queries: (company: string) => string[];
}

export interface SectionPlan {
  idx: number;
  title: string;
  brief: string;
  queries: string[];
}

export const SECTION_TEMPLATES: SectionTemplate[] = [
  {
    idx: 1,
    title: "所在行业",
    focus: "分析公司所在行业的现有规模与未来预测规模、相关支持性与限制性政策、最新行业趋势。",
    manufacturingExtra:
      "该公司涉及制造业：补充统计中国及全球产能、已投产规模、产能利用率；分析供给量与需求量，判断未来市场供大于求还是供小于求，以及产品价格走势。",
    queries: (c) => [`${c} 所在行业 市场规模 预测 趋势`, `${c} 行业 政策 产能 供需 价格`],
  },
  {
    idx: 2,
    title: "市场竞争格局与竞争对手",
    focus: "梳理市场竞争格局，列出主要竞争对手并分析各自优劣势。",
    queries: (c) => [`${c} 竞争对手 市场份额`, `${c} 行业 竞争格局 对比`],
  },
  {
    idx: 3,
    title: "业务模式、产品及特点",
    focus: "说明公司的业务模式、主要产品/服务介绍及其特点与差异化。",
    queries: (c) => [`${c} 业务模式 主营业务`, `${c} 产品 介绍 特点`],
  },
  {
    idx: 4,
    title: "主要客户",
    focus: "列出主要客户及客户集中度，说明客户关系与依赖风险。",
    queries: (c) => [`${c} 主要客户 大客户`, `${c} 客户集中度`],
  },
  {
    idx: 5,
    title: "战略合作伙伴",
    focus: "梳理战略合作伙伴及合作内容（合资、联盟、长期协议等）。",
    queries: (c) => [`${c} 战略合作 合作伙伴`, `${c} 合资 联盟 协议`],
  },
  {
    idx: 6,
    title: "主要供应商与供应链",
    focus:
      "列出主要供应商及其供应的主要产品；分析供应链中主要产品各自所占成本比例、市场供求关系、价格走势、技术难易程度、是否存在瓶颈。",
    queries: (c) => [`${c} 供应商 供应链`, `${c} 原材料 成本 占比 瓶颈`],
  },
  {
    idx: 7,
    title: "主要股东情况",
    focus: "列出主要股东名字；调查股东财务状况、信用情况、是否有监管处罚及各类负面新闻。",
    queries: (c) => [`${c} 股东 股权结构`, `${c} 股东 处罚 负面 新闻`],
  },
];

export function buildPlan(company: string, isManufacturing: boolean): SectionPlan[] {
  return SECTION_TEMPLATES.map((t) => ({
    idx: t.idx,
    title: t.title,
    brief: t.focus + (isManufacturing && t.manufacturingExtra ? `\n${t.manufacturingExtra}` : ""),
    queries: t.queries(company),
  }));
}
```

- [ ] **Step 4: 验证通过**

Run: `npm test -- sections`
Expected: 5 passed

- [ ] **Step 5: Commit**

```bash
git add research-backend/src/pipeline/sections.ts research-backend/tests/sections.test.ts
git commit -m "feat(backend): 7-section research templates per req#1"
```

---

### Task 6: parseJsonLoose（json.ts）

**Files:**
- Create: `research-backend/src/pipeline/json.ts`
- Test: `research-backend/tests/json.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
import { describe, expect, it } from "vitest";
import { parseJsonLoose } from "../src/pipeline/json";

describe("parseJsonLoose", () => {
  it("解析纯 JSON", () => {
    expect(parseJsonLoose('{"a":1}')).toEqual({ a: 1 });
  });
  it("解析夹杂文字/代码块的 JSON", () => {
    expect(parseJsonLoose('好的，结果如下：\n```json\n{"a":1}\n```\n以上')).toEqual({ a: 1 });
  });
  it("解析多行嵌套 JSON", () => {
    expect(parseJsonLoose('前缀 {"a":{"b":[1,2]},"c":"x"} 后缀')).toEqual({ a: { b: [1, 2] }, c: "x" });
  });
  it("无 JSON 时返回 null", () => {
    expect(parseJsonLoose("没有任何对象")).toBeNull();
    expect(parseJsonLoose("{坏的json")).toBeNull();
  });
});
```

- [ ] **Step 2: 验证失败**

Run: `npm test -- json`
Expected: FAIL

- [ ] **Step 3: 实现 `src/pipeline/json.ts`**

```ts
/** 从模型输出中宽容地提取第一个 JSON 对象（容忍前后缀文字与 ```json 围栏）。 */
export function parseJsonLoose<T = unknown>(text: string): T | null {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    return JSON.parse(m[0]) as T;
  } catch {
    return null;
  }
}
```

- [ ] **Step 4: 验证通过**

Run: `npm test -- json`
Expected: 4 passed

- [ ] **Step 5: Commit**

```bash
git add research-backend/src/pipeline/json.ts research-backend/tests/json.test.ts
git commit -m "feat(backend): tolerant JSON extraction from LLM output"
```

---

### Task 7: 实体确认（entity.ts）

**Files:**
- Create: `research-backend/src/pipeline/entity.ts`
- Test: `research-backend/tests/entity.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
import { describe, expect, it } from "vitest";
import { resolveEntity } from "../src/pipeline/entity";
import { MockLlm, MockSearch } from "../src/providers/mock";

const ENTITY_JSON = JSON.stringify({
  canonicalName: "宁德时代新能源科技股份有限公司",
  listed: true, ticker: "300750.SZ", website: "https://www.catl.com",
  summary: "全球动力电池龙头", isManufacturing: true, ambiguous: false,
});

describe("resolveEntity", () => {
  it("有 generateWithSearch 时直接用原生搜索", async () => {
    const llm = new MockLlm([{ match: "确认公司主体", reply: ENTITY_JSON }]);
    const e = await resolveEntity("宁德时代", undefined, llm, undefined);
    expect(e.canonicalName).toContain("宁德时代");
    expect(e.isManufacturing).toBe(true);
  });
  it("无原生搜索时走 SearchProvider 注入上下文", async () => {
    const llm = new MockLlm([{ match: "确认公司主体", reply: ENTITY_JSON }]);
    // 删除原生搜索能力以走检索分支
    (llm as unknown as { generateWithSearch?: unknown }).generateWithSearch = undefined;
    const search = new MockSearch([{ title: "CATL", url: "https://x", snippet: "电池" }]);
    const e = await resolveEntity("宁德时代", "关注产能", llm, search);
    expect(e.listed).toBe(true);
    const prompt = llm.calls[0].prompt;
    expect(prompt).toContain("CATL");
    expect(prompt).toContain("关注产能");
  });
  it("模型输出无法解析时抛错", async () => {
    const llm = new MockLlm([], "完全不是 JSON");
    await expect(resolveEntity("X", undefined, llm, undefined)).rejects.toThrow(/实体确认失败/);
  });
});
```

- [ ] **Step 2: 验证失败**

Run: `npm test -- entity`
Expected: FAIL

- [ ] **Step 3: 实现 `src/pipeline/entity.ts`**

```ts
import type { LlmProvider, SearchProvider } from "../providers/types";
import { parseJsonLoose } from "./json";

export interface Entity {
  canonicalName: string;
  listed: boolean;
  ticker?: string;
  website?: string;
  summary: string;
  isManufacturing: boolean;
  ambiguous: boolean;
  note?: string;
}

const SYSTEM = "你是一名严谨的投资研究分析师。只输出 JSON，不要输出任何其他文字。";

function entityPrompt(company: string, notes: string | undefined, context: string): string {
  return `请确认公司主体「${company}」${notes ? `（用户补充：${notes}）` : ""}。
${context ? `以下是检索到的参考信息：\n${context}\n` : ""}
输出严格 JSON（无法确认的字段可省略）：
{"canonicalName": "公司全称", "listed": true 或 false, "ticker": "股票代码",
 "website": "官网", "summary": "一句话简介", "isManufacturing": true 或 false,
 "ambiguous": true 或 false, "note": "如有同名歧义请说明你选择了哪个主体"}`;
}

export async function resolveEntity(
  company: string,
  notes: string | undefined,
  primary: LlmProvider,
  search: SearchProvider | undefined,
): Promise<Entity> {
  let raw: string;
  if (primary.generateWithSearch) {
    raw = (await primary.generateWithSearch({ system: SYSTEM, prompt: entityPrompt(company, notes, "") })).text;
  } else {
    let context = "";
    if (search) {
      const results = await search.search(`${company} 公司 简介 官网`, { maxResults: 5 });
      context = results.map((r) => `- ${r.title}（${r.url}）：${r.snippet}`).join("\n");
    }
    raw = await primary.generate({ system: SYSTEM, prompt: entityPrompt(company, notes, context) });
  }
  const parsed = parseJsonLoose<Partial<Entity>>(raw);
  if (!parsed?.canonicalName) throw new Error("实体确认失败：无法从模型输出解析公司主体");
  return {
    listed: false, summary: "", isManufacturing: false, ambiguous: false,
    ...parsed,
    canonicalName: parsed.canonicalName,
  };
}
```

- [ ] **Step 4: 验证通过**

Run: `npm test -- entity`
Expected: 3 passed

- [ ] **Step 5: Commit**

```bash
git add research-backend/src/pipeline/entity.ts research-backend/tests/entity.test.ts
git commit -m "feat(backend): entity resolution stage"
```

---

### Task 8: 分段研究（research.ts）

**Files:**
- Create: `research-backend/src/pipeline/research.ts`
- Test: `research-backend/tests/research.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
import { describe, expect, it } from "vitest";
import type { Entity } from "../src/pipeline/entity";
import { draftSection } from "../src/pipeline/research";
import { buildPlan } from "../src/pipeline/sections";
import { MockLlm, MockSearch } from "../src/providers/mock";

const entity: Entity = {
  canonicalName: "宁德时代新能源科技股份有限公司",
  listed: true, summary: "动力电池龙头", isManufacturing: true, ambiguous: false,
};

describe("draftSection", () => {
  it("原生搜索路径：返回正文与 citations", async () => {
    const llm = new MockLlm([{ match: "撰写本章节", reply: "## 行业\n- 要点" }]);
    const plan = buildPlan(entity.canonicalName, true)[0];
    const d = await draftSection(plan, entity, llm, undefined);
    expect(d.draftMd).toContain("行业");
    expect(d.citations.length).toBeGreaterThan(0);
    expect(d.degraded).toBe(false);
  });
  it("检索注入路径：prompt 含检索结果，citations 来自检索且去重", async () => {
    const llm = new MockLlm([{ match: "撰写本章节", reply: "正文 [1]" }]);
    (llm as unknown as { generateWithSearch?: unknown }).generateWithSearch = undefined;
    const search = new MockSearch([
      { title: "新闻A", url: "https://a", snippet: "片段A" },
      { title: "新闻A重复", url: "https://a", snippet: "片段A2" },
      { title: "新闻B", url: "https://b", snippet: "片段B" },
    ]);
    const plan = buildPlan(entity.canonicalName, true)[1];
    const d = await draftSection(plan, entity, llm, search);
    expect(llm.calls[0].prompt).toContain("片段A");
    expect(d.citations.map((c) => c.url)).toEqual(["https://a", "https://b"]);
  });
  it("无 SearchProvider 也能起草（上下文为空）", async () => {
    const llm = new MockLlm([{ match: "撰写本章节", reply: "正文" }]);
    (llm as unknown as { generateWithSearch?: unknown }).generateWithSearch = undefined;
    const plan = buildPlan(entity.canonicalName, false)[2];
    const d = await draftSection(plan, entity, llm, undefined);
    expect(d.draftMd).toBe("正文");
    expect(d.citations).toEqual([]);
  });
});
```

- [ ] **Step 2: 验证失败**

Run: `npm test -- research`
Expected: FAIL

- [ ] **Step 3: 实现 `src/pipeline/research.ts`**

```ts
import type { Citation, LlmProvider, SearchProvider, SearchResult } from "../providers/types";
import type { Entity } from "./entity";
import type { SectionPlan } from "./sections";

export interface SectionDraft {
  idx: number;
  title: string;
  draftMd: string;
  citations: Citation[];
  degraded: boolean;
}

const SYSTEM =
  "你是一名资深投资研究分析师，为投资决策撰写尽调报告章节。要求：以 Markdown 撰写；事实尽量给出来源；无法确认的信息明确标注「待核实」；不要编造数据。";

function dedupeCitations(list: Citation[]): Citation[] {
  const seen = new Set<string>();
  return list.filter((c) => (seen.has(c.url) ? false : (seen.add(c.url), true)));
}

function dedupeResults(list: SearchResult[]): SearchResult[] {
  const seen = new Set<string>();
  return list.filter((r) => (seen.has(r.url) ? false : (seen.add(r.url), true)));
}

export async function draftSection(
  plan: SectionPlan,
  entity: Entity,
  primary: LlmProvider,
  search: SearchProvider | undefined,
): Promise<SectionDraft> {
  const intro = `研究对象：${entity.canonicalName}（${entity.summary}）\n章节：${plan.title}\n研究要点：\n${plan.brief}`;

  if (primary.generateWithSearch) {
    const { text, citations } = await primary.generateWithSearch({
      system: SYSTEM,
      prompt: `${intro}\n\n请联网检索后撰写本章节（500-900 字，Markdown，优先使用小标题与要点列表）。`,
    });
    return { idx: plan.idx, title: plan.title, draftMd: text, citations: dedupeCitations(citations), degraded: false };
  }

  const results: SearchResult[] = [];
  if (search) {
    for (const q of plan.queries.slice(0, 2)) {
      results.push(...(await search.search(q, { maxResults: 5 })));
    }
  }
  const unique = dedupeResults(results).slice(0, 8);
  const context = unique.map((r, i) => `[${i + 1}] ${r.title}（${r.url}）\n${r.snippet}`).join("\n\n");
  const text = await primary.generate({
    system: SYSTEM,
    prompt: `${intro}\n\n参考资料：\n${context || "（无检索结果，请基于公开常识谨慎撰写并大量标注「待核实」）"}\n\n请基于参考资料撰写本章节（500-900 字，Markdown），引用资料时标注 [编号]。`,
  });
  return {
    idx: plan.idx, title: plan.title, draftMd: text,
    citations: unique.map((r) => ({ title: r.title, url: r.url })), degraded: false,
  };
}
```

- [ ] **Step 4: 验证通过**

Run: `npm test -- research`
Expected: 3 passed

- [ ] **Step 5: Commit**

```bash
git add research-backend/src/pipeline/research.ts research-backend/tests/research.test.ts
git commit -m "feat(backend): per-section search-and-draft stage"
```

---

### Task 9: 交叉校验（verify.ts）

**Files:**
- Create: `research-backend/src/pipeline/verify.ts`
- Test: `research-backend/tests/verify.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
import { describe, expect, it } from "vitest";
import type { Entity } from "../src/pipeline/entity";
import type { SectionDraft } from "../src/pipeline/research";
import { normalizeVerify, verifySection } from "../src/pipeline/verify";
import { MockLlm } from "../src/providers/mock";

const entity: Entity = { canonicalName: "A公司", listed: false, summary: "测试", isManufacturing: false, ambiguous: false };
const draft: SectionDraft = { idx: 1, title: "所在行业", draftMd: "草稿内容", citations: [], degraded: false };

describe("verifySection", () => {
  it("解析校验 JSON", async () => {
    const verifier = new MockLlm([{ match: "复核", reply: '{"status":"conflicting","notes":"规模数据互相矛盾"}' }]);
    const v = await verifySection(draft, entity, verifier);
    expect(v).toEqual({ status: "conflicting", notes: "规模数据互相矛盾" });
  });
  it("输出无法解析时归为 low-confidence", async () => {
    const verifier = new MockLlm([], "我觉得还行");
    const v = await verifySection(draft, entity, verifier);
    expect(v.status).toBe("low-confidence");
  });
});

describe("normalizeVerify", () => {
  it("非法 status 归为 low-confidence", () => {
    expect(normalizeVerify({ status: "great", notes: "x" }).status).toBe("low-confidence");
    expect(normalizeVerify(null).status).toBe("low-confidence");
  });
  it("合法值透传", () => {
    expect(normalizeVerify({ status: "verified", notes: "ok" })).toEqual({ status: "verified", notes: "ok" });
  });
});
```

- [ ] **Step 2: 验证失败**

Run: `npm test -- verify`
Expected: FAIL

- [ ] **Step 3: 实现 `src/pipeline/verify.ts`**

```ts
import type { LlmProvider } from "../providers/types";
import type { Entity } from "./entity";
import type { SectionDraft } from "./research";
import { parseJsonLoose } from "./json";

export type VerifyStatus = "verified" | "low-confidence" | "conflicting" | "missing";

export interface VerifyResult {
  status: VerifyStatus;
  notes: string;
}

const SYSTEM = "你是一名独立尽调复核员，任务是挑错：核对章节中的关键事实是否可靠。只输出 JSON。";

export function normalizeVerify(raw: unknown): VerifyResult {
  const ok = ["verified", "low-confidence", "conflicting"];
  if (raw && typeof raw === "object" && ok.includes((raw as { status?: string }).status ?? "")) {
    const r = raw as { status: VerifyStatus; notes?: unknown };
    return { status: r.status, notes: String(r.notes ?? "") };
  }
  return { status: "low-confidence", notes: "复核输出无法解析，按低置信处理" };
}

export async function verifySection(draft: SectionDraft, entity: Entity, verifier: LlmProvider): Promise<VerifyResult> {
  const raw = await verifier.generate({
    system: SYSTEM,
    prompt: `公司：${entity.canonicalName}\n章节《${draft.title}》草稿：\n${draft.draftMd}\n\n请复核该章节关键事实的可靠性，输出严格 JSON：\n{"status": "verified" 或 "low-confidence" 或 "conflicting", "notes": "一两句复核说明，指出低置信或互相矛盾之处"}`,
    maxTokens: 800,
  });
  return normalizeVerify(parseJsonLoose(raw));
}
```

- [ ] **Step 4: 验证通过**

Run: `npm test -- verify`
Expected: 4 passed

- [ ] **Step 5: Commit**

```bash
git add research-backend/src/pipeline/verify.ts research-backend/tests/verify.test.ts
git commit -m "feat(backend): second-model cross-verification stage"
```

---

### Task 10: A4 报告汇编（report.ts）

**Files:**
- Create: `research-backend/src/pipeline/report.ts`
- Test: `research-backend/tests/report.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
import { describe, expect, it } from "vitest";
import type { Entity } from "../src/pipeline/entity";
import { assembleReport } from "../src/pipeline/report";

const entity: Entity = {
  canonicalName: "宁德时代新能源科技股份有限公司", listed: true, ticker: "300750.SZ",
  summary: "动力电池龙头", isManufacturing: true, ambiguous: true, note: "存在同名贸易公司，已选上市主体",
};

function sections() {
  return [
    { idx: 1, title: "所在行业", draftMd: "## 规模\n- **大**\n- 增长", citations: [{ title: "来源A", url: "https://a" }], degraded: false, verify: { status: "verified" as const, notes: "可靠" } },
    { idx: 2, title: "市场竞争格局与竞争对手", draftMd: "正文<script>alert(1)</script>", citations: [{ title: "来源A", url: "https://a" }, { title: "来源B", url: "https://b" }], degraded: false, verify: { status: "conflicting" as const, notes: "份额数据矛盾" } },
    { idx: 3, title: "业务模式、产品及特点", draftMd: "> ⚠ 检索失败，需人工补充", citations: [], degraded: true, verify: { status: "missing" as const, notes: "该章节未能获取" } },
  ];
}

describe("assembleReport", () => {
  const html = assembleReport({ entity, company: "宁德时代", notes: "关注产能", sections: sections(), generatedAt: "2026-06-12" });

  it("自包含 HTML + A4 打印样式", () => {
    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain("@page");
    expect(html).toContain("210mm");
  });
  it("封面含公司、日期、歧义说明与置信总评", () => {
    expect(html).toContain("宁德时代新能源科技股份有限公司");
    expect(html).toContain("2026-06-12");
    expect(html).toContain("已选上市主体");
    expect(html).toContain("1/3 段已校验");
  });
  it("渲染 markdown：标题/加粗/列表", () => {
    expect(html).toContain("<h4>规模</h4>");
    expect(html).toContain("<strong>大</strong>");
    expect(html).toContain("<li>增长</li>");
  });
  it("转义正文 HTML，防注入", () => {
    expect(html).not.toContain("<script>alert");
    expect(html).toContain("&lt;script&gt;");
  });
  it("校验徽标按状态渲染", () => {
    expect(html).toContain("已校验");
    expect(html).toContain("数据冲突");
    expect(html).toContain("缺失");
    expect(html).toContain("份额数据矛盾");
  });
  it("来源附录按 URL 去重", () => {
    expect(html.match(/https:\/\/a/g)!.length).toBe(1);
    expect(html).toContain("https://b");
  });
});
```

- [ ] **Step 2: 验证失败**

Run: `npm test -- report`
Expected: FAIL

- [ ] **Step 3: 实现 `src/pipeline/report.ts`**

```ts
import type { Entity } from "./entity";
import type { SectionDraft } from "./research";
import type { VerifyResult } from "./verify";

export interface ReportInput {
  entity: Entity;
  company: string;
  notes?: string;
  sections: Array<SectionDraft & { verify: VerifyResult }>;
  generatedAt: string;
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** 极简 Markdown 渲染：先整体转义，再处理 ##/###、**bold**、- 列表、引用与段落。 */
export function mdToHtml(md: string): string {
  const lines = esc(md).split(/\r?\n/);
  const out: string[] = [];
  let inList = false;
  const closeList = () => { if (inList) { out.push("</ul>"); inList = false; } };
  for (const raw of lines) {
    const line = raw.trim();
    const inline = (s: string) => s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    if (!line) { closeList(); continue; }
    if (line.startsWith("### ")) { closeList(); out.push(`<h5>${inline(line.slice(4))}</h5>`); }
    else if (line.startsWith("## ")) { closeList(); out.push(`<h4>${inline(line.slice(3))}</h4>`); }
    else if (line.startsWith("# ")) { closeList(); out.push(`<h4>${inline(line.slice(2))}</h4>`); }
    else if (line.startsWith("- ") || line.startsWith("* ")) {
      if (!inList) { out.push("<ul>"); inList = true; }
      out.push(`<li>${inline(line.slice(2))}</li>`);
    } else if (line.startsWith("&gt; ")) { closeList(); out.push(`<blockquote>${inline(line.slice(5))}</blockquote>`); }
    else { closeList(); out.push(`<p>${inline(line)}</p>`); }
  }
  closeList();
  return out.join("\n");
}

const BADGE: Record<VerifyResult["status"], { label: string; bg: string; fg: string }> = {
  verified: { label: "已校验", bg: "#e8f5ee", fg: "#1f7a4d" },
  "low-confidence": { label: "低置信", bg: "#fdf3e3", fg: "#9a6a12" },
  conflicting: { label: "数据冲突", bg: "#fdeaea", fg: "#a13030" },
  missing: { label: "缺失", bg: "#eef0f4", fg: "#5a6678" },
};

export function assembleReport(input: ReportInput): string {
  const { entity, sections } = input;
  const verifiedCount = sections.filter((s) => s.verify.status === "verified").length;
  const allCitations = sections.flatMap((s) => s.citations);
  const seen = new Set<string>();
  const citations = allCitations.filter((c) => (seen.has(c.url) ? false : (seen.add(c.url), true)));

  const sectionHtml = sections
    .map((s) => {
      const b = BADGE[s.verify.status];
      return `
      <section>
        <h3><span class="idx">${s.idx}</span> ${esc(s.title)}
          <span class="badge" style="background:${b.bg};color:${b.fg}">${b.label}</span></h3>
        ${s.verify.notes ? `<p class="verify-note">复核：${esc(s.verify.notes)}</p>` : ""}
        <div class="body">${mdToHtml(s.draftMd)}</div>
      </section>`;
    })
    .join("\n");

  const citationHtml = citations.length
    ? `<section><h3>来源附录</h3><ol class="cites">${citations
        .map((c) => `<li>${esc(c.title)} — <a href="${esc(c.url)}">${esc(c.url)}</a></li>`)
        .join("")}</ol></section>`
    : "";

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>尽调报告 · ${esc(entity.canonicalName)}</title>
<style>
  @page { size: A4; margin: 18mm 16mm; }
  :root { --navy:#1f3864; --muted:#5a6678; --border:#dfe5ee; }
  * { box-sizing: border-box; }
  body { font-family: "Source Han Sans SC","Noto Sans CJK SC","PingFang SC",sans-serif;
         color:#1c2533; max-width:210mm; margin:0 auto; padding:24px; line-height:1.75; font-size:13.5px; }
  .cover { border-bottom:3px solid var(--navy); padding-bottom:18px; margin-bottom:26px; }
  .cover .kicker { font-size:11px; letter-spacing:.16em; text-transform:uppercase; color:var(--navy); font-weight:600; }
  .cover h1 { font-size:24px; margin:8px 0 4px; }
  .cover .meta { color:var(--muted); font-size:12.5px; }
  .cover .summary-line { margin-top:10px; font-size:13px; }
  .notice { background:#fdf3e3; border:1px solid #f3e2bd; border-radius:8px; padding:8px 12px; margin-top:10px; font-size:12.5px; color:#9a6a12; }
  section { margin-bottom:24px; break-inside:avoid-page; }
  h3 { font-size:16px; border-left:4px solid var(--navy); padding-left:10px; margin:0 0 8px; }
  h4 { font-size:14px; margin:14px 0 6px; } h5 { font-size:13px; margin:12px 0 4px; }
  .idx { display:inline-block; min-width:1.4em; color:var(--navy); }
  .badge { font-size:11px; border-radius:999px; padding:2px 10px; margin-left:8px; vertical-align:2px; font-weight:500; }
  .verify-note { color:var(--muted); font-size:12px; margin:0 0 6px; }
  .body p { margin:6px 0; } .body ul { margin:6px 0; padding-left:20px; }
  blockquote { border-left:3px solid #e3b15c; background:#fdf8ef; margin:8px 0; padding:6px 12px; color:#7a5a17; }
  .cites { font-size:12px; color:var(--muted); padding-left:20px; } .cites a { color:#2e75b6; word-break:break-all; }
  footer { border-top:1px solid var(--border); margin-top:28px; padding-top:10px; font-size:11.5px; color:var(--muted); }
</style>
</head>
<body>
  <div class="cover">
    <div class="kicker">RE-Fund-AI · 公司智能尽调</div>
    <h1>${esc(entity.canonicalName)}</h1>
    <div class="meta">生成日期 ${esc(input.generatedAt)}
      ${entity.ticker ? `· ${esc(entity.ticker)}` : ""}
      ${entity.website ? `· ${esc(entity.website)}` : ""}
      · 置信总评：${verifiedCount}/${sections.length} 段已校验</div>
    <div class="summary-line">${esc(entity.summary)}</div>
    ${input.notes ? `<div class="meta">研究侧重：${esc(input.notes)}</div>` : ""}
    ${entity.ambiguous && entity.note ? `<div class="notice">⚠ 主体歧义：${esc(entity.note)}</div>` : ""}
  </div>
  ${sectionHtml}
  ${citationHtml}
  <footer>本报告由 AI 研究 Agent 联网检索生成并经第二模型交叉校验，标注「低置信 / 数据冲突 / 缺失」的内容请人工复核后再用于投资决策。</footer>
</body>
</html>`;
}
```

- [ ] **Step 4: 验证通过**

Run: `npm test -- report`
Expected: 6 passed

- [ ] **Step 5: Commit**

```bash
git add research-backend/src/pipeline/report.ts research-backend/tests/report.test.ts
git commit -m "feat(backend): A4 printable HTML report assembler"
```

---

### Task 11: 流水线编排 + 队列（run.ts / queue.ts）

**Files:**
- Create: `research-backend/src/pipeline/run.ts`、`research-backend/src/queue.ts`
- Test: `research-backend/tests/pipeline.test.ts`、`research-backend/tests/queue.test.ts`

- [ ] **Step 1: 写失败测试 `tests/pipeline.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { Db } from "../src/db";
import { runJob } from "../src/pipeline/run";
import { MockLlm } from "../src/providers/mock";

const ENTITY_JSON = JSON.stringify({
  canonicalName: "A股份有限公司", listed: true, summary: "测试公司", isManufacturing: false, ambiguous: false,
});

function happyLlm() {
  return new MockLlm([
    { match: "确认公司主体", reply: ENTITY_JSON },
    { match: "撰写本章节", reply: "## 小节\n- 要点一" },
  ]);
}
function happyVerifier() {
  return new MockLlm([{ match: "复核", reply: '{"status":"verified","notes":"可靠"}' }]);
}

describe("runJob", () => {
  it("happy path：7 段完成 → done + 报告落库", async () => {
    const db = new Db(":memory:");
    const job = db.createJob("A公司");
    await runJob(job.id, { db, primary: happyLlm(), verifier: happyVerifier(), search: undefined, jobTimeoutMs: 60_000 });
    const got = db.getJob(job.id)!;
    expect(got.status).toBe("done");
    expect(got.progress).toBe(7);
    expect(db.listSections(job.id)).toHaveLength(7);
    const html = db.getReport(job.id)!;
    expect(html).toContain("A股份有限公司");
    expect(html).toContain("7/7 段已校验");
  });

  it("单段两次失败 → 该段降级，整单仍 done", async () => {
    const db = new Db(":memory:");
    const job = db.createJob("A公司");
    const primary = new MockLlm([
      { match: "确认公司主体", reply: ENTITY_JSON },
      { match: "主要客户", reply: "", fail: true },
      { match: "撰写本章节", reply: "正文" },
    ]);
    await runJob(job.id, { db, primary, verifier: happyVerifier(), search: undefined, jobTimeoutMs: 60_000 });
    const got = db.getJob(job.id)!;
    expect(got.status).toBe("done");
    const s4 = db.listSections(job.id).find((s) => s.idx === 4)!;
    expect(s4.draft_md).toContain("需人工补充");
    expect(s4.verify_status).toBe("missing");
  });

  it("实体确认失败 → 整单 failed", async () => {
    const db = new Db(":memory:");
    const job = db.createJob("A公司");
    const primary = new MockLlm([{ match: "确认公司主体", reply: "不是JSON" }]);
    await runJob(job.id, { db, primary, verifier: happyVerifier(), search: undefined, jobTimeoutMs: 60_000 });
    const got = db.getJob(job.id)!;
    expect(got.status).toBe("failed");
    expect(got.error).toContain("实体确认失败");
  });

  it("超时 → 剩余段降级为缺失，报告仍生成", async () => {
    const db = new Db(":memory:");
    const job = db.createJob("A公司");
    await runJob(job.id, { db, primary: happyLlm(), verifier: happyVerifier(), search: undefined, jobTimeoutMs: -1 });
    const got = db.getJob(job.id)!;
    expect(got.status).toBe("done");
    for (const s of db.listSections(job.id)) {
      expect(s.draft_md).toContain("超时");
      expect(s.verify_status).toBe("missing");
    }
  });
});
```

- [ ] **Step 2: 写失败测试 `tests/queue.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { JobQueue } from "../src/queue";

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("JobQueue", () => {
  it("FIFO 串行执行", async () => {
    const done: string[] = [];
    let release: (() => void) | null = null;
    const q = new JobQueue(async (id) => {
      if (id === "a") await new Promise<void>((r) => { release = r; });
      done.push(id);
    });
    q.enqueue("a");
    q.enqueue("b");
    await tick();
    expect(done).toEqual([]);      // a 还挂着，b 不得开跑
    release!();
    await tick(); await tick();
    expect(done).toEqual(["a", "b"]);
  });
  it("runner 抛错不阻塞后续任务", async () => {
    const done: string[] = [];
    const q = new JobQueue(async (id) => {
      if (id === "bad") throw new Error("x");
      done.push(id);
    });
    q.enqueue("bad");
    q.enqueue("ok");
    await tick(); await tick();
    expect(done).toEqual(["ok"]);
  });
});
```

- [ ] **Step 3: 验证失败**

Run: `npm test -- pipeline queue`
Expected: FAIL

- [ ] **Step 4: 实现 `src/queue.ts`**

```ts
export class JobQueue {
  private q: string[] = [];
  private running = false;

  constructor(private runner: (jobId: string) => Promise<void>) {}

  enqueue(jobId: string): void {
    this.q.push(jobId);
    void this.tick();
  }

  private async tick(): Promise<void> {
    if (this.running) return;
    const id = this.q.shift();
    if (!id) return;
    this.running = true;
    try {
      await this.runner(id);
    } catch {
      // runner 内部应自行落库错误；此处仅保证队列继续
    } finally {
      this.running = false;
      void this.tick();
    }
  }
}
```

- [ ] **Step 5: 实现 `src/pipeline/run.ts`**

```ts
import type { Db } from "../db";
import type { LlmProvider, SearchProvider } from "../providers/types";
import { resolveEntity } from "./entity";
import { assembleReport } from "./report";
import { draftSection, type SectionDraft } from "./research";
import { buildPlan, type SectionPlan } from "./sections";
import { verifySection, type VerifyResult } from "./verify";

export interface PipelineDeps {
  db: Db;
  primary: LlmProvider;
  verifier: LlmProvider;
  search: SearchProvider | undefined;
  jobTimeoutMs: number;
  now?: () => number;
}

const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function degraded(plan: SectionPlan, note: string): SectionDraft {
  return { idx: plan.idx, title: plan.title, draftMd: `> ⚠ ${note}`, citations: [], degraded: true };
}

export async function runJob(jobId: string, deps: PipelineDeps): Promise<void> {
  const { db, primary, verifier, search } = deps;
  const now = deps.now ?? Date.now;
  const deadline = now() + deps.jobTimeoutMs;
  const job = db.getJob(jobId);
  if (!job) return;

  try {
    db.updateJob(jobId, { status: "running", stage: "entity" });
    const entity = await resolveEntity(job.company, job.notes ?? undefined, primary, search);

    db.updateJob(jobId, { stage: "plan" });
    const plans = buildPlan(entity.canonicalName, entity.isManufacturing);

    db.updateJob(jobId, { stage: "research" });
    const drafts: SectionDraft[] = [];
    for (const plan of plans) {
      let draft: SectionDraft;
      if (now() > deadline) {
        draft = degraded(plan, "任务超时，该章节未能完成，需人工补充");
      } else {
        try {
          draft = await draftSection(plan, entity, primary, search);
        } catch {
          try {
            draft = await draftSection(plan, entity, primary, search); // 重试 1 次
          } catch (e) {
            draft = degraded(plan, `检索/起草失败（${msg(e)}），需人工补充`);
          }
        }
      }
      drafts.push(draft);
      db.saveSection({
        job_id: jobId, idx: draft.idx, title: draft.title, draft_md: draft.draftMd,
        verify_status: null, verify_notes: null, citations_json: JSON.stringify(draft.citations),
      });
      db.updateJob(jobId, { progress: drafts.length });
    }

    db.updateJob(jobId, { stage: "verify" });
    const verified: Array<SectionDraft & { verify: VerifyResult }> = [];
    for (const draft of drafts) {
      let v: VerifyResult;
      if (draft.degraded) v = { status: "missing", notes: "该章节未能获取" };
      else if (now() > deadline) v = { status: "low-confidence", notes: "任务超时，未完成交叉校验" };
      else {
        try {
          v = await verifySection(draft, entity, verifier);
        } catch {
          v = { status: "low-confidence", notes: "校验调用失败，按低置信处理" };
        }
      }
      verified.push({ ...draft, verify: v });
      db.saveSection({
        job_id: jobId, idx: draft.idx, title: draft.title, draft_md: draft.draftMd,
        verify_status: v.status, verify_notes: v.notes, citations_json: JSON.stringify(draft.citations),
      });
    }

    db.updateJob(jobId, { stage: "report" });
    const html = assembleReport({
      entity, company: job.company, notes: job.notes ?? undefined,
      sections: verified, generatedAt: new Date(now()).toISOString().slice(0, 10),
    });
    db.saveReport(jobId, html);
    db.updateJob(jobId, { status: "done", stage: "report", progress: plans.length });
  } catch (e) {
    db.updateJob(jobId, { status: "failed", error: msg(e) });
  }
}
```

- [ ] **Step 6: 验证通过**

Run: `npm test -- pipeline queue`
Expected: 6 passed

- [ ] **Step 7: 全量回归**

Run: `npm test`
Expected: 全部通过

- [ ] **Step 8: Commit**

```bash
git add research-backend/src/pipeline/run.ts research-backend/src/queue.ts research-backend/tests/pipeline.test.ts research-backend/tests/queue.test.ts
git commit -m "feat(backend): pipeline orchestrator with degrade/retry/timeout + FIFO queue"
```

---

### Task 12: 真实 provider（anthropic / openai-compat / tavily / router）

**Files:**
- Create: `research-backend/src/providers/anthropic.ts`、`research-backend/src/providers/openai-compat.ts`、`research-backend/src/providers/tavily.ts`、`research-backend/src/providers/router.ts`
- Test: `research-backend/tests/providers.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
import { describe, expect, it } from "vitest";
import { AnthropicProvider } from "../src/providers/anthropic";
import { OpenAICompatProvider } from "../src/providers/openai-compat";
import { buildLlm, buildSearch } from "../src/providers/router";
import { TavilyProvider } from "../src/providers/tavily";

type FetchFn = typeof globalThis.fetch;
const jsonRes = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("AnthropicProvider", () => {
  it("generate 解析文本 blocks", async () => {
    const fetchFn: FetchFn = async (url, init) => {
      expect(String(url)).toContain("/v1/messages");
      const body = JSON.parse(String(init!.body));
      expect(body.model).toBe("claude-sonnet-4-6");
      expect((init!.headers as Record<string, string>)["x-api-key"]).toBe("k");
      return jsonRes({ content: [{ type: "text", text: "你好" }] });
    };
    const p = new AnthropicProvider("k", "claude-sonnet-4-6", undefined, fetchFn);
    expect(await p.generate({ prompt: "hi" })).toBe("你好");
  });
  it("generateWithSearch 收集 url citations 且带 web_search 工具", async () => {
    const fetchFn: FetchFn = async (_url, init) => {
      const body = JSON.parse(String(init!.body));
      expect(body.tools[0].name).toBe("web_search");
      return jsonRes({
        content: [
          { type: "server_tool_use", name: "web_search" },
          { type: "text", text: "结论", citations: [{ url: "https://a", title: "A" }] },
        ],
      });
    };
    const p = new AnthropicProvider("k", "m", undefined, fetchFn);
    const r = await p.generateWithSearch({ prompt: "查" });
    expect(r.text).toBe("结论");
    expect(r.citations).toEqual([{ title: "A", url: "https://a" }]);
  });
  it("非 2xx 抛错", async () => {
    const p = new AnthropicProvider("k", "m", undefined, async () => new Response("err", { status: 500 }));
    await expect(p.generate({ prompt: "x" })).rejects.toThrow(/anthropic 500/);
  });
});

describe("OpenAICompatProvider", () => {
  it("generate 走 chat/completions 并取 message.content", async () => {
    const fetchFn: FetchFn = async (url, init) => {
      expect(String(url)).toBe("https://api.deepseek.com/chat/completions");
      const body = JSON.parse(String(init!.body));
      expect(body.messages[0]).toEqual({ role: "system", content: "S" });
      return jsonRes({ choices: [{ message: { content: "回复" } }] });
    };
    const p = new OpenAICompatProvider("k", "deepseek-chat", "https://api.deepseek.com", fetchFn);
    expect(await p.generate({ system: "S", prompt: "hi" })).toBe("回复");
  });
});

describe("TavilyProvider", () => {
  it("search 映射 results", async () => {
    const fetchFn: FetchFn = async (url, init) => {
      expect(String(url)).toContain("tavily.com/search");
      expect((init!.headers as Record<string, string>).Authorization).toBe("Bearer tk");
      return jsonRes({ results: [{ title: "T", url: "https://t", content: "C" }] });
    };
    const p = new TavilyProvider("tk", fetchFn);
    expect(await p.search("q")).toEqual([{ title: "T", url: "https://t", snippet: "C" }]);
  });
});

describe("router", () => {
  it("按配置构建", () => {
    expect(buildLlm({ provider: "mock", apiKey: "", model: "m" }).name).toBe("mock");
    expect(buildLlm({ provider: "anthropic", apiKey: "k", model: "m" }).name).toBe("anthropic");
    expect(buildLlm({ provider: "openai-compat", apiKey: "k", model: "m" }).name).toBe("openai-compat");
    expect(() => buildLlm({ provider: "nope", apiKey: "", model: "m" })).toThrow(/未知/);
    expect(buildSearch({ provider: "none", apiKey: "" })).toBeUndefined();
    expect(buildSearch({ provider: "tavily", apiKey: "k" })!.name).toBe("tavily");
  });
  it("openai-compat 主研究无 generateWithSearch（走检索注入路径）", () => {
    const p = buildLlm({ provider: "openai-compat", apiKey: "k", model: "m" });
    expect(p.generateWithSearch).toBeUndefined();
  });
});
```

- [ ] **Step 2: 验证失败**

Run: `npm test -- providers`
Expected: FAIL

- [ ] **Step 3: 实现 `src/providers/anthropic.ts`**

```ts
import type { Citation, GenerateRequest, LlmProvider } from "./types";

type FetchFn = typeof globalThis.fetch;

interface ContentBlock {
  type: string;
  text?: string;
  citations?: Array<{ url?: string; title?: string }>;
}

export class AnthropicProvider implements LlmProvider {
  name = "anthropic";

  constructor(
    private apiKey: string,
    private model: string,
    private baseUrl = "https://api.anthropic.com",
    private fetchFn: FetchFn = globalThis.fetch,
  ) {}

  private async call(body: Record<string, unknown>): Promise<{ content?: ContentBlock[] }> {
    const res = await this.fetchFn(`${this.baseUrl}/v1/messages`, {
      method: "POST",
      headers: { "x-api-key": this.apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(180_000),
    });
    if (!res.ok) throw new Error(`anthropic ${res.status}: ${(await res.text()).slice(0, 300)}`);
    return res.json() as Promise<{ content?: ContentBlock[] }>;
  }

  private static collect(data: { content?: ContentBlock[] }): { text: string; citations: Citation[] } {
    const texts: string[] = [];
    const cites: Citation[] = [];
    for (const block of data.content ?? []) {
      if (block.type === "text" && block.text) {
        texts.push(block.text);
        for (const c of block.citations ?? []) {
          if (c.url) cites.push({ title: c.title ?? c.url, url: c.url });
        }
      }
    }
    return { text: texts.join(""), citations: cites };
  }

  async generate(req: GenerateRequest): Promise<string> {
    const data = await this.call({
      model: this.model,
      max_tokens: req.maxTokens ?? 4000,
      ...(req.system ? { system: req.system } : {}),
      messages: [{ role: "user", content: req.prompt }],
    });
    return AnthropicProvider.collect(data).text;
  }

  async generateWithSearch(req: GenerateRequest): Promise<{ text: string; citations: Citation[] }> {
    const data = await this.call({
      model: this.model,
      max_tokens: req.maxTokens ?? 6000,
      ...(req.system ? { system: req.system } : {}),
      messages: [{ role: "user", content: req.prompt }],
      tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 6 }],
    });
    return AnthropicProvider.collect(data);
  }
}
```

- [ ] **Step 4: 实现 `src/providers/openai-compat.ts`**

```ts
import type { GenerateRequest, LlmProvider } from "./types";

type FetchFn = typeof globalThis.fetch;

export class OpenAICompatProvider implements LlmProvider {
  name = "openai-compat";
  // 注意：刻意不实现 generateWithSearch —— 走 SearchProvider 检索注入路径

  constructor(
    private apiKey: string,
    private model: string,
    private baseUrl = "https://api.openai.com/v1",
    private fetchFn: FetchFn = globalThis.fetch,
  ) {}

  async generate(req: GenerateRequest): Promise<string> {
    const messages = [
      ...(req.system ? [{ role: "system", content: req.system }] : []),
      { role: "user", content: req.prompt },
    ];
    const res = await this.fetchFn(`${this.baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: this.model, messages, max_tokens: req.maxTokens ?? 4000 }),
      signal: AbortSignal.timeout(180_000),
    });
    if (!res.ok) throw new Error(`openai-compat ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: unknown } }> };
    const text = data.choices?.[0]?.message?.content;
    if (typeof text !== "string") throw new Error("openai-compat: 响应缺少 message.content");
    return text;
  }
}
```

- [ ] **Step 5: 实现 `src/providers/tavily.ts`**

```ts
import type { SearchProvider, SearchResult } from "./types";

type FetchFn = typeof globalThis.fetch;

export class TavilyProvider implements SearchProvider {
  name = "tavily";

  constructor(private apiKey: string, private fetchFn: FetchFn = globalThis.fetch) {}

  async search(query: string, opts?: { maxResults?: number }): Promise<SearchResult[]> {
    const res = await this.fetchFn("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({ query, max_results: opts?.maxResults ?? 5, search_depth: "basic" }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`tavily ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = (await res.json()) as { results?: Array<{ title?: string; url: string; content?: string }> };
    return (data.results ?? []).map((r) => ({ title: r.title ?? r.url, url: r.url, snippet: r.content ?? "" }));
  }
}
```

- [ ] **Step 6: 实现 `src/providers/router.ts`**

```ts
import type { ProviderConfig } from "../config";
import { AnthropicProvider } from "./anthropic";
import { MockLlm, MockSearch } from "./mock";
import { OpenAICompatProvider } from "./openai-compat";
import { TavilyProvider } from "./tavily";
import type { LlmProvider, SearchProvider } from "./types";

export function buildLlm(p: ProviderConfig): LlmProvider {
  switch (p.provider) {
    case "mock":
      return new MockLlm();
    case "anthropic":
      return new AnthropicProvider(p.apiKey, p.model, p.baseUrl);
    case "openai-compat":
      return new OpenAICompatProvider(p.apiKey, p.model, p.baseUrl);
    default:
      throw new Error(`未知 LLM provider: ${p.provider}`);
  }
}

export function buildSearch(s: { provider: string; apiKey: string }): SearchProvider | undefined {
  switch (s.provider) {
    case "none":
      return undefined;
    case "mock":
      return new MockSearch();
    case "tavily":
      return new TavilyProvider(s.apiKey);
    default:
      throw new Error(`未知搜索 provider: ${s.provider}`);
  }
}
```

- [ ] **Step 7: 验证通过 + 全量回归**

Run: `npm test`
Expected: 全部通过

- [ ] **Step 8: Commit**

```bash
git add research-backend/src/providers research-backend/tests/providers.test.ts
git commit -m "feat(backend): anthropic/openai-compat/tavily providers + router"
```

---

### Task 13: HTTP API（routes.ts + index.ts）

**Files:**
- Create: `research-backend/src/routes.ts`、`research-backend/src/index.ts`
- Test: `research-backend/tests/api.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
import { describe, expect, it } from "vitest";
import { Db } from "../src/db";
import { createApp } from "../src/routes";

function setup() {
  const db = new Db(":memory:");
  const enqueued: string[] = [];
  const app = createApp({ db, enqueue: (id) => enqueued.push(id), apiKey: "secret" });
  const auth = { Authorization: "Bearer secret" };
  return { db, enqueued, app, auth };
}

describe("API", () => {
  it("无 bearer → 401", async () => {
    const { app } = setup();
    expect((await app.request("/jobs")).status).toBe(401);
    expect((await app.request("/jobs", { method: "POST" })).status).toBe(401);
  });
  it("health 无需鉴权", async () => {
    const { app } = setup();
    expect((await app.request("/health")).status).toBe(200);
  });
  it("POST /jobs 创建并入队", async () => {
    const { app, auth, db, enqueued } = setup();
    const res = await app.request("/jobs", {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ companyName: "宁德时代", notes: "产能" }),
    });
    expect(res.status).toBe(201);
    const { jobId } = await res.json();
    expect(db.getJob(jobId)!.company).toBe("宁德时代");
    expect(enqueued).toEqual([jobId]);
  });
  it("POST /jobs 非法 body → 400", async () => {
    const { app, auth } = setup();
    const bad = await app.request("/jobs", { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ companyName: "  " }) });
    expect(bad.status).toBe(400);
  });
  it("GET /jobs 列表 + GET /jobs/:id 详情", async () => {
    const { app, auth, db } = setup();
    const job = db.createJob("A");
    const list = await (await app.request("/jobs", { headers: auth })).json();
    expect(list.jobs[0].id).toBe(job.id);
    const detail = await (await app.request(`/jobs/${job.id}`, { headers: auth })).json();
    expect(detail.company).toBe("A");
    expect((await app.request("/jobs/nope", { headers: auth })).status).toBe(404);
  });
  it("报告：未完成 409，完成后 200 text/html", async () => {
    const { app, auth, db } = setup();
    const job = db.createJob("A");
    expect((await app.request(`/jobs/${job.id}/report`, { headers: auth })).status).toBe(409);
    db.updateJob(job.id, { status: "done" });
    db.saveReport(job.id, "<html>R</html>");
    const res = await app.request(`/jobs/${job.id}/report`, { headers: auth });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/html");
    expect(await res.text()).toBe("<html>R</html>");
  });
});
```

- [ ] **Step 2: 验证失败**

Run: `npm test -- api`
Expected: FAIL

- [ ] **Step 3: 实现 `src/routes.ts`**

```ts
import { Hono } from "hono";
import { bearerAuth } from "hono/bearer-auth";
import type { Db, JobRow } from "./db";

function summary(j: JobRow) {
  return { id: j.id, company: j.company, status: j.status, stage: j.stage, progress: j.progress, createdAt: j.created_at };
}

export function createApp(opts: { db: Db; enqueue: (jobId: string) => void; apiKey: string }): Hono {
  const app = new Hono();

  app.get("/health", (c) => c.json({ ok: true }));

  const guard = bearerAuth({ token: opts.apiKey });
  app.use("/jobs", guard);
  app.use("/jobs/*", guard);

  app.post("/jobs", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { companyName?: unknown; notes?: unknown } | null;
    const name = typeof body?.companyName === "string" ? body.companyName.trim() : "";
    if (!name || name.length > 100) return c.json({ error: "companyName 必填且不超过 100 字" }, 400);
    const notes = typeof body?.notes === "string" ? body.notes.slice(0, 2000) : undefined;
    const job = opts.db.createJob(name, notes);
    opts.enqueue(job.id);
    return c.json({ jobId: job.id }, 201);
  });

  app.get("/jobs", (c) => c.json({ jobs: opts.db.listJobs().map(summary) }));

  app.get("/jobs/:id", (c) => {
    const job = opts.db.getJob(c.req.param("id"));
    if (!job) return c.json({ error: "任务不存在" }, 404);
    return c.json({ ...summary(job), notes: job.notes, error: job.error, updatedAt: job.updated_at });
  });

  app.get("/jobs/:id/report", (c) => {
    const job = opts.db.getJob(c.req.param("id"));
    if (!job) return c.json({ error: "任务不存在" }, 404);
    if (job.status !== "done") return c.json({ error: "报告尚未生成" }, 409);
    const html = opts.db.getReport(job.id);
    if (!html) return c.json({ error: "报告缺失" }, 404);
    return c.html(html);
  });

  return app;
}
```

- [ ] **Step 4: 实现 `src/index.ts`**

```ts
import { serve } from "@hono/node-server";
import { loadConfig } from "./config";
import { Db } from "./db";
import { runJob } from "./pipeline/run";
import { buildLlm, buildSearch } from "./providers/router";
import { JobQueue } from "./queue";
import { createApp } from "./routes";

const config = loadConfig();
const db = new Db(config.dbPath);
db.failInterrupted(); // 重启恢复：中断任务判失败

const primary = buildLlm(config.primary);
const verifier = buildLlm(config.verifier);
const search = buildSearch(config.search);

const queue = new JobQueue((jobId) =>
  runJob(jobId, { db, primary, verifier, search, jobTimeoutMs: config.jobTimeoutMs }),
);

const app = createApp({ db, enqueue: (id) => queue.enqueue(id), apiKey: config.backendApiKey });

serve({ fetch: app.fetch, port: config.port });
console.log(
  `research-backend :${config.port} · primary=${primary.name}/${config.primary.model} · verifier=${verifier.name}/${config.verifier.model} · search=${search?.name ?? "none"}`,
);
```

- [ ] **Step 5: 验证通过 + typecheck + 手动启动冒烟**

Run: `npm test && npm run build`
Expected: 测试全过 + tsc 无错

Run（手动冒烟，mock 全链路）:
```bash
BACKEND_API_KEY=dev PRIMARY_PROVIDER=mock VERIFIER_PROVIDER=mock SEARCH_PROVIDER=mock DB_PATH=:memory: npx tsx src/index.ts &
sleep 2
curl -s localhost:8990/health
curl -s -X POST localhost:8990/jobs -H 'Authorization: Bearer dev' -H 'Content-Type: application/json' -d '{"companyName":"测试公司"}'
sleep 2
curl -s localhost:8990/jobs -H 'Authorization: Bearer dev'
kill %1
```
Expected: health ok；job 创建后数秒变 done（mock 即时完成）

- [ ] **Step 6: Commit**

```bash
git add research-backend/src/routes.ts research-backend/src/index.ts research-backend/tests/api.test.ts
git commit -m "feat(backend): hono api with bearer auth + server entry with boot recovery"
```

---

### Task 14: portal 代理层（backend-proxy + 3 个 API 路由）

**Files:**
- Create: `portal-v2/lib/backend-proxy.ts`、`portal-v2/app/api/diligence/jobs/route.ts`、`portal-v2/app/api/diligence/jobs/[jobId]/route.ts`、`portal-v2/app/api/diligence/jobs/[jobId]/report/route.ts`
- Test: `portal-v2/tests/diligence-proxy.test.ts`

- [ ] **Step 1: 写失败测试 `tests/diligence-proxy.test.ts`**

```ts
import { afterEach, describe, expect, it, vi } from "vitest";
import { proxyBackend } from "@/lib/backend-proxy";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function env() {
  vi.stubEnv("RESEARCH_BACKEND_URL", "https://backend.example.com");
  vi.stubEnv("BACKEND_API_KEY", "sk");
}

describe("proxyBackend", () => {
  it("未配置 env → 503", async () => {
    vi.stubEnv("RESEARCH_BACKEND_URL", "");
    vi.stubEnv("BACKEND_API_KEY", "");
    expect((await proxyBackend("/jobs")).status).toBe(503);
  });
  it("注入 Bearer 并透传状态与 Content-Type", async () => {
    env();
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      expect(url).toBe("https://backend.example.com/jobs");
      expect((init.headers as Record<string, string>).Authorization).toBe("Bearer sk");
      return new Response("<html>r</html>", { status: 200, headers: { "Content-Type": "text/html" } });
    });
    vi.stubGlobal("fetch", fetchMock);
    const res = await proxyBackend("/jobs");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/html");
    expect(await res.text()).toBe("<html>r</html>");
  });
  it("POST 透传 body", async () => {
    env();
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      expect(init.method).toBe("POST");
      expect(init.body).toBe('{"companyName":"A"}');
      return Response.json({ jobId: "1" }, { status: 201 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const res = await proxyBackend("/jobs", { method: "POST", body: '{"companyName":"A"}' });
    expect(res.status).toBe(201);
  });
  it("后端不可达 → 502", async () => {
    env();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("conn refused"); }));
    expect((await proxyBackend("/jobs")).status).toBe(502);
  });
});
```

- [ ] **Step 2: 验证失败**

Run: `cd portal-v2 && npx vitest run tests/diligence-proxy.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现 `lib/backend-proxy.ts`**

```ts
/**
 * portal → research-backend 服务端代理。
 * 浏览器永不直连后端：本模块只在服务端（edge 路由函数）运行，
 * 负责注入 BACKEND_API_KEY 并透传响应。
 */
export async function proxyBackend(
  path: string,
  init?: { method?: string; body?: string },
): Promise<Response> {
  const base = process.env.RESEARCH_BACKEND_URL;
  const key = process.env.BACKEND_API_KEY;
  if (!base || !key) return Response.json({ error: "研究后端未配置" }, { status: 503 });

  let res: Response;
  try {
    res = await fetch(`${base.replace(/\/$/, "")}${path}`, {
      method: init?.method ?? "GET",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: init?.body,
    });
  } catch {
    return Response.json({ error: "研究后端不可达" }, { status: 502 });
  }
  return new Response(res.body, {
    status: res.status,
    headers: { "Content-Type": res.headers.get("Content-Type") ?? "application/json" },
  });
}
```

- [ ] **Step 4: 实现 `app/api/diligence/jobs/route.ts`**

```ts
import { NextRequest } from "next/server";
import { isAuthenticated } from "@/lib/auth-server";
import { proxyBackend } from "@/lib/backend-proxy";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await isAuthenticated())) return Response.json({ error: "未授权，请先登录" }, { status: 401 });
  return proxyBackend("/jobs");
}

export async function POST(request: NextRequest) {
  if (!(await isAuthenticated())) return Response.json({ error: "未授权，请先登录" }, { status: 401 });
  const body = await request.text();
  return proxyBackend("/jobs", { method: "POST", body });
}
```

- [ ] **Step 5: 实现 `app/api/diligence/jobs/[jobId]/route.ts`**

```ts
import { isAuthenticated } from "@/lib/auth-server";
import { proxyBackend } from "@/lib/backend-proxy";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ jobId: string }> }) {
  if (!(await isAuthenticated())) return Response.json({ error: "未授权，请先登录" }, { status: 401 });
  const { jobId } = await params;
  return proxyBackend(`/jobs/${encodeURIComponent(jobId)}`);
}
```

- [ ] **Step 6: 实现 `app/api/diligence/jobs/[jobId]/report/route.ts`**

```ts
import { isAuthenticated } from "@/lib/auth-server";
import { proxyBackend } from "@/lib/backend-proxy";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ jobId: string }> }) {
  if (!(await isAuthenticated())) return Response.json({ error: "未授权，请先登录" }, { status: 401 });
  const { jobId } = await params;
  return proxyBackend(`/jobs/${encodeURIComponent(jobId)}/report`);
}
```

- [ ] **Step 7: 验证通过**

Run: `npx vitest run`（portal-v2 内）
Expected: 既有 18 项 + 新 4 项全过

- [ ] **Step 8: Commit**

```bash
git add portal-v2/lib/backend-proxy.ts portal-v2/app/api/diligence portal-v2/tests/diligence-proxy.test.ts
git commit -m "feat(portal): authenticated server-side proxy to research backend"
```

---

### Task 15: portal 前端（/diligence 页面 + 组件 + 首页卡片）

**Files:**
- Create: `portal-v2/components/DiligencePanel.tsx`、`portal-v2/components/ReportViewer.tsx`、`portal-v2/app/diligence/page.tsx`、`portal-v2/app/diligence/[jobId]/page.tsx`
- Modify: `portal-v2/app/page.tsx`（网格内、`{models.map(...)}` 之后、虚线「新增模型」卡片之前插入 `<DiligenceCard />`；文件底部追加组件定义）

- [ ] **Step 1: 实现 `components/DiligencePanel.tsx`**

```tsx
"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

interface JobSummary {
  id: string;
  company: string;
  status: "queued" | "running" | "done" | "failed";
  stage: string | null;
  progress: number;
  createdAt: string;
}

const STATUS_LABEL: Record<JobSummary["status"], string> = {
  queued: "排队中", running: "研究中", done: "已完成", failed: "失败",
};
const STAGE_LABEL: Record<string, string> = {
  entity: "确认公司主体", plan: "生成研究计划", research: "分段检索与起草",
  verify: "交叉校验", report: "汇编报告",
};

export default function DiligencePanel() {
  const [company, setCompany] = useState("");
  const [notes, setNotes] = useState("");
  const [jobs, setJobs] = useState<JobSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/diligence/jobs");
      if (res.ok) setJobs((await res.json()).jobs ?? []);
    } catch { /* 网络抖动忽略，下个周期重试 */ }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  useEffect(() => {
    const active = jobs.some((j) => j.status === "queued" || j.status === "running");
    if (active && !timer.current) timer.current = setInterval(() => void refresh(), 5000);
    if (!active && timer.current) { clearInterval(timer.current); timer.current = null; }
    return () => { if (timer.current) { clearInterval(timer.current); timer.current = null; } };
  }, [jobs, refresh]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!company.trim()) return;
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/diligence/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyName: company.trim(), notes: notes.trim() || undefined }),
      });
      if (!res.ok) {
        setError((await res.json().catch(() => ({}))).error ?? "提交失败，请稍后重试");
        return;
      }
      setCompany("");
      setNotes("");
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  const input = {
    width: "100%", padding: "10px 13px", borderRadius: 10, fontSize: 14,
    border: "1px solid var(--border)", background: "var(--surface)",
  } as const;

  return (
    <div style={{ marginTop: 28 }}>
      <form onSubmit={submit} className="rounded-[18px] p-6"
        style={{ background: "var(--surface)", border: "1px solid var(--border)", boxShadow: "0 18px 36px -26px rgba(15,27,48,.18)" }}>
        <div className="grid gap-4" style={{ gridTemplateColumns: "1fr 1.6fr auto" }}>
          <div>
            <label className="block mb-1.5" style={{ fontSize: 12, color: "var(--muted)" }}>公司名 *</label>
            <input style={input} value={company} onChange={(e) => setCompany(e.target.value)} placeholder="如：宁德时代" maxLength={100} required />
          </div>
          <div>
            <label className="block mb-1.5" style={{ fontSize: 12, color: "var(--muted)" }}>研究侧重（选填）</label>
            <input style={input} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="如：重点关注产能与供应链瓶颈" maxLength={500} />
          </div>
          <div style={{ alignSelf: "end" }}>
            <button type="submit" disabled={busy || !company.trim()} className="font-semibold"
              style={{ padding: "10px 22px", borderRadius: 10, border: "none", cursor: "pointer",
                       background: "var(--navy)", color: "#fff", opacity: busy || !company.trim() ? 0.55 : 1 }}>
              {busy ? "提交中…" : "发起尽调"}
            </button>
          </div>
        </div>
        {error && <p style={{ color: "#a13030", fontSize: 13, marginTop: 10 }}>{error}</p>}
      </form>

      <div className="rounded-[18px] mt-5 overflow-hidden" style={{ border: "1px solid var(--border)", background: "var(--surface)" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
          <thead>
            <tr style={{ background: "#f4f6fb", color: "var(--muted)", fontSize: 12, textAlign: "left" }}>
              <th style={{ padding: "10px 16px" }}>公司</th>
              <th style={{ padding: "10px 16px" }}>状态</th>
              <th style={{ padding: "10px 16px" }}>进度</th>
              <th style={{ padding: "10px 16px" }}>发起时间</th>
              <th style={{ padding: "10px 16px" }}></th>
            </tr>
          </thead>
          <tbody>
            {jobs.length === 0 && (
              <tr><td colSpan={5} style={{ padding: "22px 16px", color: "var(--muted)" }}>尚无尽调任务，输入公司名发起第一单。</td></tr>
            )}
            {jobs.map((j) => (
              <tr key={j.id} style={{ borderTop: "1px solid var(--border)" }}>
                <td style={{ padding: "11px 16px", fontWeight: 600 }}>{j.company}</td>
                <td style={{ padding: "11px 16px" }}>
                  {STATUS_LABEL[j.status]}
                  {j.status === "running" && j.stage ? (
                    <span style={{ color: "var(--muted)", fontSize: 12 }}>（{STAGE_LABEL[j.stage] ?? j.stage}）</span>
                  ) : null}
                </td>
                <td style={{ padding: "11px 16px" }} className="num">{j.progress}/7 段</td>
                <td style={{ padding: "11px 16px", color: "var(--muted)" }} className="num">{j.createdAt.slice(0, 16).replace("T", " ")}</td>
                <td style={{ padding: "11px 16px", textAlign: "right" }}>
                  {j.status === "done" ? (
                    <Link href={`/diligence/${j.id}`} style={{ color: "var(--navy)", fontWeight: 600 }}>查看报告 →</Link>
                  ) : j.status === "failed" ? (
                    <span style={{ color: "#a13030", fontSize: 12 }}>已失败，可重新提交</span>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: 实现 `components/ReportViewer.tsx`**

```tsx
"use client";

import { useEffect, useRef, useState } from "react";

export default function ReportViewer({ jobId }: { jobId: string }) {
  const [status, setStatus] = useState<string>("loading");
  const [html, setHtml] = useState("");
  const [error, setError] = useState("");
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    let stop = false;
    async function tick() {
      try {
        const res = await fetch(`/api/diligence/jobs/${jobId}`);
        if (!res.ok) { setError("任务不存在或后端不可达"); return; }
        const job = await res.json();
        if (stop) return;
        setStatus(job.status);
        if (job.status === "done") {
          const r = await fetch(`/api/diligence/jobs/${jobId}/report`);
          if (r.ok) setHtml(await r.text());
          else setError("报告获取失败");
        } else if (job.status === "failed") {
          setError(job.error ?? "任务失败");
        } else {
          setTimeout(() => void tick(), 5000);
        }
      } catch {
        if (!stop) setTimeout(() => void tick(), 5000);
      }
    }
    void tick();
    return () => { stop = true; };
  }, [jobId]);

  if (error) return <p style={{ color: "#a13030", marginTop: 24 }}>{error}</p>;
  if (!html) return <p style={{ color: "var(--muted)", marginTop: 24 }}>报告生成中（{status}）… 本页会自动刷新。</p>;

  return (
    <div style={{ marginTop: 20 }}>
      <button onClick={() => frame.current?.contentWindow?.print()} className="font-semibold"
        style={{ padding: "9px 20px", borderRadius: 10, border: "1px solid var(--border)", background: "var(--surface)", cursor: "pointer", marginBottom: 14 }}>
        打印 / 另存 PDF
      </button>
      <iframe ref={frame} srcDoc={html} title="尽调报告"
        style={{ width: "100%", height: "78vh", border: "1px solid var(--border)", borderRadius: 14, background: "#fff" }} />
    </div>
  );
}
```

- [ ] **Step 3: 实现 `app/diligence/page.tsx`**

```tsx
import Link from "next/link";
import { redirect } from "next/navigation";
import { isAuthenticated } from "@/lib/auth-server";
import DiligencePanel from "@/components/DiligencePanel";
import LogoutButton from "@/components/LogoutButton";
import { BrandMark } from "@/components/icons";

export const dynamic = "force-dynamic";

export default async function DiligencePage() {
  if (!(await isAuthenticated())) redirect("/login");
  return (
    <>
      <header className="sticky top-0 z-20" style={{ background: "rgba(244,246,251,.82)", backdropFilter: "blur(12px)", borderBottom: "1px solid var(--border)" }}>
        <div className="mx-auto flex items-center justify-between" style={{ maxWidth: 1180, padding: "14px 28px" }}>
          <Link href="/" className="flex items-center gap-3 font-semibold tracking-tight"><BrandMark /> RE-Fund-AI</Link>
          <LogoutButton />
        </div>
      </header>
      <main className="mx-auto" style={{ maxWidth: 1180, padding: "38px 28px 60px" }}>
        <div style={{ fontSize: 12, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--blue)", fontWeight: 600 }}>公司智能尽调</div>
        <h1 className="font-semibold tracking-tight" style={{ fontSize: 30, margin: "10px 0 8px" }}>研究 Agent 工作台</h1>
        <p style={{ color: "var(--muted)", maxWidth: "66ch", lineHeight: 1.7, fontSize: 15 }}>
          输入公司名，研究 Agent 联网检索并按 7 段模板起草尽调报告（行业 / 竞争 / 业务 / 客户 / 伙伴 / 供应链 / 股东），
          第二模型交叉校验后输出 A4 可打印报告。单次任务约需数分钟，可离开本页，任务在后台继续。
        </p>
        <DiligencePanel />
      </main>
    </>
  );
}
```

- [ ] **Step 4: 实现 `app/diligence/[jobId]/page.tsx`**

```tsx
import Link from "next/link";
import { redirect } from "next/navigation";
import { isAuthenticated } from "@/lib/auth-server";
import ReportViewer from "@/components/ReportViewer";
import LogoutButton from "@/components/LogoutButton";
import { BrandMark } from "@/components/icons";

export const dynamic = "force-dynamic";

export default async function DiligenceReportPage({ params }: { params: Promise<{ jobId: string }> }) {
  if (!(await isAuthenticated())) redirect("/login");
  const { jobId } = await params;
  return (
    <>
      <header className="sticky top-0 z-20" style={{ background: "rgba(244,246,251,.82)", backdropFilter: "blur(12px)", borderBottom: "1px solid var(--border)" }}>
        <div className="mx-auto flex items-center justify-between" style={{ maxWidth: 1180, padding: "14px 28px" }}>
          <Link href="/" className="flex items-center gap-3 font-semibold tracking-tight"><BrandMark /> RE-Fund-AI</Link>
          <div className="flex items-center gap-4">
            <Link href="/diligence" style={{ fontSize: 13, color: "var(--navy)", fontWeight: 600 }}>← 返回任务列表</Link>
            <LogoutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto" style={{ maxWidth: 1180, padding: "30px 28px 60px" }}>
        <ReportViewer jobId={jobId} />
      </main>
    </>
  );
}
```

- [ ] **Step 5: 修改 `app/page.tsx` 加入口卡片**

在网格 div 内、`{models.map(...)}` 块之后、虚线「新增模型」卡片 div 之前插入一行：

```tsx
          <DiligenceCard />
```

并在文件底部（`ModelCard` 组件之后）追加：

```tsx
function DiligenceCard() {
  return (
    <Link href="/diligence"
      className="group relative block overflow-hidden rounded-[18px] p-6 transition hover:-translate-y-[3px]"
      style={{
        gridColumn: "1 / -1",
        background: "linear-gradient(135deg,#f8f4ea,#fdfbf6)",
        border: "1px solid #e8ddc4",
        boxShadow: "0 18px 36px -26px rgba(15,27,48,.18)",
      }}>
      <div className="flex items-start justify-between gap-3">
        <div className="font-semibold tracking-tight" style={{ fontSize: 17, lineHeight: 1.25 }}>公司智能尽调 · 研究 Agent</div>
        <span className="num" style={{ fontSize: 11, color: "#8a6a14", background: "#f6eed8", border: "1px solid #e8ddc4", borderRadius: 999, padding: "3px 9px" }}>NEW</span>
      </div>
      <p style={{ color: "var(--muted)", fontSize: 13.5, lineHeight: 1.65, margin: "12px 0 14px", maxWidth: "62ch" }}>
        输入公司名，AI 联网检索并按 7 段模板（行业 / 竞争 / 业务 / 客户 / 伙伴 / 供应链 / 股东）起草尽调报告，第二模型交叉校验，输出 A4 可打印版本。
      </p>
      <div className="flex flex-wrap gap-[7px]">
        {["联网检索", "7 段模板", "双模型交叉校验", "A4 报告"].map((p) => (
          <span key={p} style={{ fontSize: 11.5, color: "#7a5a17", background: "#f9f3e3", border: "1px solid #eee3c8", borderRadius: 7, padding: "4px 9px" }}>{p}</span>
        ))}
      </div>
      <span className="absolute flex items-center gap-1.5 font-semibold" style={{ right: 22, bottom: 22, fontSize: 13, color: "var(--navy)" }}>
        进入 <Arrow />
      </span>
    </Link>
  );
}
```

（`Link` 与 `Arrow` 在该文件已 import，无需新增导入。）

- [ ] **Step 6: 构建验证 + 本地预览冒烟**

Run: `cd portal-v2 && npm run build`
Expected: 编译通过，路由表新增 `ƒ /diligence`、`ƒ /diligence/[jobId]`、3 个 `/api/diligence/*`

本地冒烟（两个终端）：
```bash
# 终端1：后端（mock 模式）
cd research-backend && BACKEND_API_KEY=dev PRIMARY_PROVIDER=mock VERIFIER_PROVIDER=mock SEARCH_PROVIDER=mock npx tsx src/index.ts
# 终端2：portal
cd portal-v2 && RESEARCH_BACKEND_URL=http://localhost:8990 BACKEND_API_KEY=dev npm run dev
```
浏览器：登录（demo1234）→ 首页见尽调卡片 → /diligence 提交「测试公司」→ 数秒后状态变已完成 → 查看报告（7 段 + 徽标 + 附录）→ 打印预览正常。

- [ ] **Step 7: Commit**

```bash
git add portal-v2/components/DiligencePanel.tsx portal-v2/components/ReportViewer.tsx portal-v2/app/diligence portal-v2/app/page.tsx
git commit -m "feat(portal): diligence workbench, report viewer, home entry card"
```

---

### Task 16: OSStack 看板 + 生命周期文档

**Files:**
- Create: `docs/PHASE1_DILIGENCE_PLAN.md`

- [ ] **Step 1: 创建 `docs/PHASE1_DILIGENCE_PLAN.md`**

```markdown
# RE-Fund-AI Phase 1 · 公司智能尽调 — OSStack 编排计划

**日期**: 2026-06-12 · **PM**: OSStack（项目经理 Agent）· **沿用**: `docs/REBUILD_PLAN.md` 模式

## 来源
《AI需求调研 已填写_Jason & Vivian.docx》：9 条需求全为 Need（后续升级 Must）。
与需求方对齐后一期取 **#1 公司/产业链智能尽调**（核心）+ **#4 统一入口**（门户卡片级），
集成已有 #2 投资建模；其余入二/三期（见 spec §0）。

## 角色与生命周期（design → code → verify → deploy）
| # | 卡片 | 角色 | 状态 |
|---|---|---|---|
| 1 | 设计：spec + 实现计划 | claude (design) | ☐ |
| 2 | 编码：research-backend + portal 增量 | claude-code | ☐ |
| 3 | 测试验证：后端测试套件 + portal 回归 + mock 全链路 + 构建 | claude-code / codex | ☐ |
| 4 | 部署上线：后端主机 + EdgeOne 重部署 + 真实 key 冒烟 | claude-code + 用户 | ☐ |

## 关键产物
- spec: `docs/superpowers/specs/2026-06-12-company-diligence-design.md`
- plan: `docs/superpowers/plans/2026-06-12-company-diligence-phase1.md`
- 代码: `research-backend/`、`portal-v2/`（/diligence + 代理路由 + 首页卡片）
- 部署: `research-backend/DEPLOY.md`、EdgeOne env（RESEARCH_BACKEND_URL / BACKEND_API_KEY）

## 二期 / 三期（备忘）
二期：#5 投资人&LP动向、#6 并购抓取、#3 资管报告、后端本地化（保密）、PPT 导出、定时更新、分级账号（#4 完整版）。
三期：#7 可比公司、#8 财务三表、#9 PE Portfolio、产业链图谱。
```

- [ ] **Step 2: （尽力而为）注册 OSStack 看板卡**

Run: `node /Volumes/AIMATE_WORK/Developer/osstack/packages/cli/dist/bin.js --help`
若存在 kanban/task 子命令，按其用法为上表 4 张卡各建一条任务（标题同卡片名）；
若 CLI 不可用或无此子命令，文档即看板镜像，跳过（与 REBUILD_PLAN 模式一致，不阻塞）。

- [ ] **Step 3: 完成卡片 1（设计）与卡片 2/3 的状态随任务推进更新**

编码全部任务（Task 1-15）完成后，把卡片 1-3 勾选为 ☑（编辑本文档）。

- [ ] **Step 4: Commit**

```bash
git add docs/PHASE1_DILIGENCE_PLAN.md
git commit -m "docs: phase-1 diligence OSStack lifecycle plan"
```

---

### Task 17: 部署工件（Dockerfile + DEPLOY.md + EdgeOne env + 冒烟清单）

**Files:**
- Create: `research-backend/Dockerfile`、`research-backend/DEPLOY.md`
- Modify: `docs/DEPLOY.md`（追加 Phase 1 段落）

- [ ] **Step 1: 创建 `research-backend/Dockerfile`**

```dockerfile
FROM node:22-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY tsconfig.json ./
COPY src ./src
ENV NODE_ENV=production
EXPOSE 8990
CMD ["npx", "tsx", "src/index.ts"]
```

- [ ] **Step 2: 创建 `research-backend/DEPLOY.md`**

```markdown
# research-backend · 部署

## 形态
独立 Node 长任务服务。一期部署在可常驻的云主机（建议国内轻量服务器，2C2G 起）；
二期可整体搬迁公司内网/本地（SQLite 单文件 + 无外部依赖，搬迁 = 拷目录 + 配 env）。

## 环境变量
见 `.env.example`。生产必填：
- `BACKEND_API_KEY`：与 EdgeOne 侧一致的长随机串（`node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`）
- `PRIMARY_*` / `VERIFIER_*` / `SEARCH_*`：按实际持有的 key 配置（见 .env.example 注释）

## Docker 方式（推荐）
\`\`\`bash
docker build -t rf-research-backend .
docker run -d --name rf-research \
  --env-file .env \
  -v $(pwd)/data:/app/data \
  -p 127.0.0.1:8990:8990 \
  --restart unless-stopped \
  rf-research-backend
\`\`\`

## 裸机 pm2 方式
\`\`\`bash
npm ci --omit=dev
pm2 start "npx tsx src/index.ts" --name rf-research
pm2 save
\`\`\`

## HTTPS 反代（Caddy，自动证书）
\`\`\`
research.yourdomain.com {
  reverse_proxy 127.0.0.1:8990
}
\`\`\`

## 上线自检
1. `curl https://research.yourdomain.com/health` → `{"ok":true}`
2. 无 Bearer 调 `/jobs` → 401
3. 带 Bearer POST 一单 mock 不行（生产是真 provider）——用真实公司小冒烟：
   POST /jobs {"companyName":"<真实公司>"} → 数分钟后 done → /report 输出 7 段 A4 HTML
```

- [ ] **Step 3: `docs/DEPLOY.md` 追加 Phase 1 段落（文件末尾）**

```markdown

## 6. Phase 1 · 公司智能尽调（2026-06）
- 后端：`research-backend/` 独立部署（见 `research-backend/DEPLOY.md`），EdgeOne 不承载长任务。
- portal 新增 env（与既有 APP_PASSWORD/AUTH_SECRET 并列，仅平台环境变量）：
  \`\`\`bash
  edgeone pages env set RESEARCH_BACKEND_URL https://<backend-host>
  edgeone pages env set BACKEND_API_KEY <与后端一致的随机串>
  edgeone pages deploy -n re-fund-ai -e production -a global
  \`\`\`
- 上线自检追加：登录 → 首页见「公司智能尽调」卡片 → 发起一单 → 进度推进 → A4 报告可打印；
  未登录直接 GET /api/diligence/jobs → 401。
```

- [ ] **Step 4: 全仓最终回归**

```bash
cd research-backend && npm test && npm run build
cd ../portal-v2 && npx vitest run && npm run build
```
Expected: 后端测试全过 + tsc 干净；portal 22 项测试全过 + next build 通过

- [ ] **Step 5: Commit + 推送**

```bash
git add research-backend/Dockerfile research-backend/DEPLOY.md docs/DEPLOY.md
git commit -m "docs(deploy): phase-1 backend deploy artifacts + edgeone env additions"
git push origin main
```

- [ ] **Step 6: 实际上线（需用户参与）**

1. 用户提供：后端主机（或授权开通）、PRIMARY/VERIFIER/SEARCH 的真实 key。
2. 按 `research-backend/DEPLOY.md` 部署后端 → `/health` 通过。
3. 按上文设置 EdgeOne env → `edgeone pages deploy` 重部署 portal。
4. 真实 key E2E 冒烟：提交 1 家真实公司 → 报告 7 段齐全、来源可点、打印正常。
5. 勾掉 `docs/PHASE1_DILIGENCE_PLAN.md` 卡片 4。

---

## Self-Review 记录

- **Spec 覆盖**：§1 架构（Task 13/14）、§2 流水线五阶段（Task 5-11）、§3 适配层（Task 3/12）、§4 后端服务与存储（Task 1/4/13）、§5 前端（Task 14/15）、§6 测试（各任务 TDD + Task 11 集成）、§7 部署（Task 17）、§8 OSStack（Task 16）、§9 非目标未引入 —— 全覆盖。
- **占位符扫描**：无 TBD/TODO；Task 16 Step 2 的「尽力而为」是显式降级策略而非占位。
- **类型一致性**：`SectionPlan/SectionDraft/VerifyResult/Entity/JobRow/SectionRow` 在 Task 5/7/8/9/4 定义并在 10/11/13 复用，签名一致；`proxyBackend` 与三个路由调用一致；`isAuthenticated` 沿用现有 `lib/auth-server.ts`。
```
