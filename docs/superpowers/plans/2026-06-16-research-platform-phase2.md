# 研究平台泛化（Phase 2）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development。Steps 用 `- [ ]`。

**Goal:** 把 research-backend 从单一「公司尽调」泛化为多研究任务注册表，新增 #5 投资人&LP动向、#6 并购抓取、#9 PE组合统计三类，portal 加对应工作台；diligence 行为零变更。

**Architecture:** 新增 `src/tasks/`（ResearchTask 接口 + registry + 4 个任务）。`run.ts` 改为 `getTask(job.task_type).plan(input)` → 复用 `draftSection`/`verifySection` → 泛化的 `assembleReport`。db 加 `task_type`/`input_json` 向后兼容。portal 加通用 `/research/[taskType]` + `/api/research/*` 代理；diligence 旧路径不动。

**Tech Stack:** 同一期（Node/Hono/SQLite/vitest；Next 16 edge）。

**Spec:** `docs/superpowers/specs/2026-06-16-research-platform-phase2-design.md`

**约定:** 后端命令 `cd /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI/research-backend && ...`；portal 命令 cwd=`portal-v2`。git 提交用 `git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI ...`（cwd 会重置）。每任务一 commit。**一期既有测试必须保持全绿。**

---

### Task 1: report.ts 泛化（title/subtitle/notices）

**Files:** Modify `src/pipeline/report.ts`、`tests/report.test.ts`

报告封面改为通用 title/subtitle/notices，不再依赖 Entity。

- [ ] **Step 1: 改测试** — 把 `tests/report.test.ts` 顶部的 `assembleReport({entity, company, notes, sections, generatedAt})` 调用改为新签名。新签名见 Step 3。关键断言改为：

```ts
import { describe, expect, it } from "vitest";
import { assembleReport } from "../src/pipeline/report";

function sections() {
  return [
    { idx: 1, title: "所在行业", draftMd: "## 规模\n- **大**\n- 增长", citations: [{ title: "来源A", url: "https://a" }], degraded: false, verify: { status: "verified" as const, notes: "可靠" } },
    { idx: 2, title: "竞争", draftMd: "正文<script>alert(1)</script>", citations: [{ title: "来源A", url: "https://a" }, { title: "来源B", url: "https://b" }], degraded: false, verify: { status: "conflicting" as const, notes: "份额数据矛盾" } },
    { idx: 3, title: "业务", draftMd: "> ⚠ 检索失败", citations: [], degraded: true, verify: { status: "missing" as const, notes: "未获取" } },
  ];
}

describe("assembleReport", () => {
  const html = assembleReport({
    title: "宁德时代新能源科技股份有限公司",
    subtitle: "动力电池龙头 · 300750.SZ",
    notices: ["主体歧义：已选上市主体"],
    sections: sections(),
    generatedAt: "2026-06-12",
  });

  it("自包含 A4 HTML", () => {
    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain("@page");
    expect(html).toContain("210mm");
  });
  it("封面含 title/subtitle/notice/置信总评", () => {
    expect(html).toContain("宁德时代新能源科技股份有限公司");
    expect(html).toContain("动力电池龙头 · 300750.SZ");
    expect(html).toContain("2026-06-12");
    expect(html).toContain("已选上市主体");
    expect(html).toContain("1/3 段已校验");
  });
  it("渲染 markdown", () => {
    expect(html).toContain("<h4>规模</h4>");
    expect(html).toContain("<strong>大</strong>");
    expect(html).toContain("<li>增长</li>");
  });
  it("转义正文防注入", () => {
    expect(html).not.toContain("<script>alert");
    expect(html).toContain("&lt;script&gt;");
  });
  it("校验徽标", () => {
    expect(html).toContain("已校验");
    expect(html).toContain("数据冲突");
    expect(html).toContain("缺失");
  });
  it("来源附录去重", () => {
    expect(html.match(/https:\/\/a/g)!.length).toBe(1);
    expect(html).toContain("https://b");
  });
  it("不可信来源 URL 不渲染为链接", () => {
    const out = assembleReport({
      title: "X", subtitle: "", generatedAt: "2026-06-12",
      sections: [{ idx: 1, title: "T", draftMd: "正文", degraded: false, verify: { status: "verified" as const, notes: "" }, citations: [{ title: "恶意", url: "javascript:alert(1)" }, { title: "好", url: "https://good.example.com" }] }],
    });
    expect(out).not.toContain('href="javascript:');
    expect(out).toContain('href="https://good.example.com"');
  });
});
```

- [ ] **Step 2: 验证失败** Run: `npm test -- report` Expected: FAIL（签名不符）

- [ ] **Step 3: 改实现** — `src/pipeline/report.ts` 中：删除 `import type { Entity }`；`ReportInput` 改为：

```ts
export interface ReportInput {
  title: string;
  subtitle: string;
  notices?: string[];
  sections: Array<SectionDraft & { verify: VerifyResult }>;
  generatedAt: string;
}
```

`assembleReport` 函数体开头改为 `const { sections } = input;`，封面块替换为：

```ts
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>研究报告 · ${esc(input.title)}</title>
<style>
${REPORT_CSS}
</style>
</head>
<body>
  <div class="cover">
    <div class="kicker">RE-Fund-AI · 智能研究</div>
    <h1>${esc(input.title)}</h1>
    <div class="meta">生成日期 ${esc(input.generatedAt)} · 置信总评：${verifiedCount}/${sections.length} 段已校验</div>
    ${input.subtitle ? `<div class="summary-line">${esc(input.subtitle)}</div>` : ""}
    ${(input.notices ?? []).map((n) => `<div class="notice">⚠ ${esc(n)}</div>`).join("")}
  </div>
  ${sectionHtml}
  ${citationHtml}
  <footer>本报告由 AI 研究 Agent 联网检索生成并经第二模型交叉校验，标注「低置信 / 数据冲突 / 缺失」的内容请人工复核后再用于投资决策。</footer>
</body>
</html>`;
```

把原 `<style>…</style>` 内的 CSS 提取为模块级常量 `const REPORT_CSS = \`…\`;`（原样照搬一期 CSS 文本），其余（esc/mdToHtml/safeLink/BADGE/sectionHtml/citationHtml/verifiedCount/citations 去重）保持不变。

- [ ] **Step 4: 验证通过** Run: `npm test -- report` Expected: 7 passed

- [ ] **Step 5: Commit**
```bash
git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI add research-backend/src/pipeline/report.ts research-backend/tests/report.test.ts
git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI commit -m "refactor(backend): generalize report cover to title/subtitle/notices"
```

---

### Task 2: db.ts 多任务迁移

**Files:** Modify `src/db.ts`、`tests/db.test.ts`

- [ ] **Step 1: 追加测试** 在 `tests/db.test.ts` 末尾 `});` 前补：

```ts
  it("createResearchJob 存 task_type/input_json", () => {
    const db = new Db(":memory:");
    const j = db.createResearchJob("investor-tracking", "投资人动向 · 3 对象", JSON.stringify({ names: ["A", "B", "C"] }));
    const got = db.getJob(j.id)!;
    expect(got.task_type).toBe("investor-tracking");
    expect(got.company).toBe("投资人动向 · 3 对象");
    expect(JSON.parse(got.input_json!).names).toHaveLength(3);
  });
  it("旧 createJob 仍为 diligence", () => {
    const db = new Db(":memory:");
    const j = db.createJob("宁德时代", "关注产能");
    const got = db.getJob(j.id)!;
    expect(got.task_type).toBe("diligence");
    expect(JSON.parse(got.input_json!)).toEqual({ company: "宁德时代", notes: "关注产能" });
  });
  it("listJobs 可按 task_type 过滤", () => {
    const db = new Db(":memory:");
    db.createJob("公司X");
    db.createResearchJob("ma-scan", "并购 · 锂电", JSON.stringify({ keyword: "锂电" }));
    expect(db.listJobs()).toHaveLength(2);
    expect(db.listJobs("ma-scan")).toHaveLength(1);
    expect(db.listJobs("ma-scan")[0].company).toBe("并购 · 锂电");
  });
```

- [ ] **Step 2: 验证失败** Run: `npm test -- db` Expected: FAIL

- [ ] **Step 3: 改实现** `src/db.ts`：
  1. `JobRow` 接口加：`task_type: string;` 和 `input_json: string | null;`（放在 `notes` 后）。
  2. 建表 SQL 的 jobs 表在 `notes TEXT,` 后加：`task_type TEXT NOT NULL DEFAULT 'diligence',` 和 `input_json TEXT,`。并在 `CREATE TABLE` 之后追加幂等迁移（兼容旧库）：
```ts
    for (const col of ["task_type TEXT NOT NULL DEFAULT 'diligence'", "input_json TEXT"]) {
      try { this.d.exec(`ALTER TABLE jobs ADD COLUMN ${col}`); } catch { /* 已存在 */ }
    }
```
  3. 新增方法：
```ts
  createResearchJob(taskType: string, title: string, inputJson: string): JobRow {
    const now = new Date().toISOString();
    const row: JobRow = {
      id: randomUUID(), company: title, notes: null,
      task_type: taskType, input_json: inputJson,
      status: "queued", stage: null, progress: 0, error: null,
      created_at: now, updated_at: now,
    };
    this.d.prepare(
      `INSERT INTO jobs (id, company, notes, task_type, input_json, status, stage, progress, error, created_at, updated_at)
       VALUES (@id, @company, @notes, @task_type, @input_json, @status, @stage, @progress, @error, @created_at, @updated_at)`,
    ).run(row);
    return row;
  }
```
  4. `createJob(company, notes?)` 改为委托：
```ts
  createJob(company: string, notes?: string): JobRow {
    return this.createResearchJob("diligence", company, JSON.stringify({ company, notes: notes ?? undefined }));
  }
```
  （注意：原 createJob 的 INSERT 删除，统一走 createResearchJob。但旧测试断言 `getJob(id).notes` ——检查 `tests/db.test.ts` 现有用例：现有 createJob 测试只断言 `company`/`notes`。委托后 notes 列为 null。**需同步**：把现有 "创建并读取 job" 用例里 `expect(got.notes).toBe("关注产能")` 改为 `expect(JSON.parse(got.input_json!).notes).toBe("关注产能")`。其余 updateJob/sections/report/failInterrupted 用例不受影响。)
  5. `listJobs` 加可选过滤：
```ts
  listJobs(taskType?: string, limit = 50): JobRow[] {
    if (taskType) {
      return this.d.prepare("SELECT * FROM jobs WHERE task_type = ? ORDER BY created_at DESC, id DESC LIMIT ?").all(taskType, limit) as JobRow[];
    }
    return this.d.prepare("SELECT * FROM jobs ORDER BY created_at DESC, id DESC LIMIT ?").all(limit) as JobRow[];
  }
```

- [ ] **Step 4: 验证通过** Run: `npm test -- db` Expected: 全部通过（含新增 3 项）

- [ ] **Step 5: Commit**
```bash
git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI add research-backend/src/db.ts research-backend/tests/db.test.ts
git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI commit -m "feat(backend): jobs task_type/input_json + createResearchJob + listJobs filter"
```

---

### Task 3: 任务接口 + registry + diligence 任务

**Files:** Create `src/tasks/types.ts`、`src/tasks/diligence.ts`、`src/tasks/registry.ts`、`tests/tasks-registry.test.ts`

- [ ] **Step 1: 创建 `src/tasks/types.ts`**

```ts
import type { LlmProvider, SearchProvider } from "../providers/types";
import type { SectionPlan } from "../pipeline/sections";

export interface PlanDeps {
  primary: LlmProvider;
  verifier: LlmProvider;
  search: SearchProvider | undefined;
}

export interface ResearchPlan {
  units: SectionPlan[];
  report: { title: string; subtitle: string; notices?: string[] };
}

export type InputCheck = { ok: true; value: Record<string, unknown> } | { ok: false; error: string };

export interface ResearchTask {
  id: string;
  label: string;
  validateInput(input: unknown): InputCheck;
  plan(input: Record<string, unknown>, deps: PlanDeps): Promise<ResearchPlan>;
}
```

- [ ] **Step 2: 创建 `src/tasks/diligence.ts`**（包一期 entity+sections，行为不变）

```ts
import { resolveEntity } from "../pipeline/entity";
import { buildPlan } from "../pipeline/sections";
import type { InputCheck, PlanDeps, ResearchPlan, ResearchTask } from "./types";

export const diligenceTask: ResearchTask = {
  id: "diligence",
  label: "公司智能尽调",
  validateInput(input: unknown): InputCheck {
    const o = (input ?? {}) as Record<string, unknown>;
    const company = typeof o.company === "string" ? o.company.trim() : "";
    if (!company || company.length > 100) return { ok: false, error: "company 必填且不超过 100 字" };
    const notes = typeof o.notes === "string" ? o.notes.slice(0, 2000) : undefined;
    return { ok: true, value: { company, notes } };
  },
  async plan(input, deps: PlanDeps): Promise<ResearchPlan> {
    const company = String(input.company);
    const notes = input.notes ? String(input.notes) : undefined;
    const entity = await resolveEntity(company, notes, deps.primary, deps.search);
    const units = buildPlan(entity.canonicalName, entity.isManufacturing);
    const subtitleBits = [entity.summary, entity.ticker, entity.website].filter(Boolean) as string[];
    const notices = entity.ambiguous && entity.note ? [`主体歧义：${entity.note}`] : [];
    return {
      units,
      report: { title: entity.canonicalName, subtitle: subtitleBits.join(" · "), notices },
    };
  },
};
```

- [ ] **Step 3: 创建 `src/tasks/registry.ts`**

```ts
import { diligenceTask } from "./diligence";
import { investorTrackingTask } from "./investor-tracking";
import { maScanTask } from "./ma-scan";
import { pePortfolioTask } from "./pe-portfolio";
import type { ResearchTask } from "./types";

const TASKS: Record<string, ResearchTask> = {
  [diligenceTask.id]: diligenceTask,
  [investorTrackingTask.id]: investorTrackingTask,
  [maScanTask.id]: maScanTask,
  [pePortfolioTask.id]: pePortfolioTask,
};

export function getTask(id: string): ResearchTask | undefined {
  return TASKS[id];
}
export function listTasks(): { id: string; label: string }[] {
  return Object.values(TASKS).map((t) => ({ id: t.id, label: t.label }));
}
```

> 注：registry import 了 Task 4/5/6 才创建的三个文件 —— 先创建本任务的 4 个文件后，Task 4/5/6 完成前 registry 会编译报错。**因此 Task 3 的测试只测 diligence 与类型**，registry 全量测试放在 Task 6 之后由 Task 7 覆盖；为让 Task 3 可独立编译/提交，**本步先创建三个新任务的最小占位**见 Step 4。

- [ ] **Step 4: 创建三个任务的占位实现**（Task 4/5/6 会替换为完整版）。为每个文件写最小合法导出：

`src/tasks/investor-tracking.ts`:
```ts
import type { InputCheck, PlanDeps, ResearchPlan, ResearchTask } from "./types";
export const investorTrackingTask: ResearchTask = {
  id: "investor-tracking",
  label: "投资人 & LP 动向追踪",
  validateInput(): InputCheck { return { ok: false, error: "未实现" }; },
  async plan(_i, _d: PlanDeps): Promise<ResearchPlan> { return { units: [], report: { title: "", subtitle: "" } }; },
};
```
`src/tasks/ma-scan.ts`（同上结构，id `ma-scan`，label `投资并购事项追踪`）。
`src/tasks/pe-portfolio.ts`（同上结构，id `pe-portfolio`，label `私募基金 Portfolio 统计`）。

- [ ] **Step 5: 创建 `tests/tasks-registry.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { getTask, listTasks } from "../src/tasks/registry";
import { MockLlm, MockSearch } from "../src/providers/mock";

describe("registry", () => {
  it("注册 4 个任务", () => {
    const ids = listTasks().map((t) => t.id).sort();
    expect(ids).toEqual(["diligence", "investor-tracking", "ma-scan", "pe-portfolio"]);
  });
  it("getTask 未知返回 undefined", () => {
    expect(getTask("nope")).toBeUndefined();
  });
});

describe("diligence task", () => {
  const deps = { primary: new MockLlm(), verifier: new MockLlm(), search: new MockSearch() };
  it("validateInput 校验 company", () => {
    expect(diligenceOk()).toBe(true);
    expect(getTask("diligence")!.validateInput({}).ok).toBe(false);
  });
  it("plan 产出 7 段 + 实体标题（mock）", async () => {
    const t = getTask("diligence")!;
    const v = t.validateInput({ company: "测试公司" });
    if (!v.ok) throw new Error(v.error);
    const plan = await t.plan(v.value, deps);
    expect(plan.units).toHaveLength(7);
    expect(plan.report.title).toContain("Mock");
  });
});

function diligenceOk(): boolean {
  return getTask("diligence")!.validateInput({ company: "宁德时代" }).ok;
}
```
（顶部补 `import { getTask as _ } ...` 已含；`diligenceOk` 用 getTask。）

- [ ] **Step 6: 验证** Run: `npm test -- tasks-registry` Expected: registry 2 项 + diligence 2 项通过。再跑 `npm test` 确认一期全绿。

- [ ] **Step 7: Commit**
```bash
git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI add research-backend/src/tasks research-backend/tests/tasks-registry.test.ts
git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI commit -m "feat(backend): research task registry + diligence task wrapper + placeholders"
```

---

### Task 4: investor-tracking 任务（#5）

**Files:** Replace `src/tasks/investor-tracking.ts`、Create `tests/task-investor.test.ts`

- [ ] **Step 1: 写测试 `tests/task-investor.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { investorTrackingTask as task } from "../src/tasks/investor-tracking";
import { MockLlm, MockSearch } from "../src/providers/mock";

const deps = { primary: new MockLlm(), verifier: new MockLlm(), search: new MockSearch() };

describe("investor-tracking", () => {
  it("validateInput 解析多行名录", () => {
    const v = task.validateInput({ names: "红杉中国\n高瓴资本\n\nIDG资本", period: "近一个月" });
    expect(v.ok).toBe(true);
    if (v.ok) { expect(v.value.names).toEqual(["红杉中国", "高瓴资本", "IDG资本"]); expect(v.value.period).toBe("近一个月"); }
  });
  it("validateInput 支持数组名录", () => {
    const v = task.validateInput({ names: ["A", "B"] });
    expect(v.ok).toBe(true);
  });
  it("空名录报错", () => {
    expect(task.validateInput({ names: "  \n " }).ok).toBe(false);
    expect(task.validateInput({}).ok).toBe(false);
  });
  it("超过 20 个对象报错", () => {
    const many = Array.from({ length: 21 }, (_, i) => `对象${i}`);
    expect(task.validateInput({ names: many }).ok).toBe(false);
  });
  it("plan 每个对象一个 unit，标题=对象名", async () => {
    const v = task.validateInput({ names: ["红杉中国", "高瓴资本"], period: "近一个月" });
    if (!v.ok) throw new Error(v.error);
    const plan = await task.plan(v.value, deps);
    expect(plan.units).toHaveLength(2);
    expect(plan.units.map((u) => u.title)).toEqual(["红杉中国", "高瓴资本"]);
    expect(plan.units[0].brief).toContain("近一个月");
    expect(plan.units[0].brief).toContain("新增投资");
    expect(plan.units[0].queries.join("")).toContain("红杉中国");
    expect(plan.report.title).toContain("投资人");
    expect(plan.report.subtitle).toContain("2");
  });
});
```

- [ ] **Step 2: 验证失败** Run: `npm test -- task-investor` Expected: FAIL

- [ ] **Step 3: 实现 `src/tasks/investor-tracking.ts`**

```ts
import type { SectionPlan } from "../pipeline/sections";
import type { InputCheck, PlanDeps, ResearchPlan, ResearchTask } from "./types";

function parseNames(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((s) => String(s).trim()).filter(Boolean);
  if (typeof raw === "string") return raw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  return [];
}

export const investorTrackingTask: ResearchTask = {
  id: "investor-tracking",
  label: "投资人 & LP 动向追踪",
  validateInput(input: unknown): InputCheck {
    const o = (input ?? {}) as Record<string, unknown>;
    const names = parseNames(o.names);
    if (names.length === 0) return { ok: false, error: "请至少录入 1 个投资人/LP（每行一个）" };
    if (names.length > 20) return { ok: false, error: "单次最多追踪 20 个对象" };
    const period = typeof o.period === "string" && o.period.trim() ? o.period.trim().slice(0, 50) : "近一个月";
    return { ok: true, value: { names, period } };
  },
  async plan(input, _deps: PlanDeps): Promise<ResearchPlan> {
    const names = (input.names as string[]);
    const period = String(input.period ?? "近一个月");
    const units: SectionPlan[] = names.map((name, i) => ({
      idx: i + 1,
      title: name,
      brief: `追踪「${name}」${period}的最新动态：新增投资/出资、市场拓展、撤资或退出、投资成果、对外公开表态与战略变化。逐条列出并标注时间与来源。`,
      queries: [`${name} ${period} 投资 动态`, `${name} 出资 LP 新闻`, `${name} 退出 募资`],
    }));
    return {
      units,
      report: { title: "投资人 & LP 动向追踪", subtitle: `${names.length} 个对象 · ${period}`, notices: [] },
    };
  },
};
```

- [ ] **Step 4: 验证通过** Run: `npm test -- task-investor` Expected: 5 passed

- [ ] **Step 5: Commit**
```bash
git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI add research-backend/src/tasks/investor-tracking.ts research-backend/tests/task-investor.test.ts
git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI commit -m "feat(backend): investor-tracking task (#5)"
```

---

### Task 5: ma-scan 任务（#6）

**Files:** Replace `src/tasks/ma-scan.ts`、Create `tests/task-ma.test.ts`

- [ ] **Step 1: 写测试 `tests/task-ma.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { maScanTask as task } from "../src/tasks/ma-scan";
import { MockLlm, MockSearch } from "../src/providers/mock";

const deps = { primary: new MockLlm(), verifier: new MockLlm(), search: new MockSearch() };

describe("ma-scan", () => {
  it("validateInput 校验 keyword", () => {
    expect(task.validateInput({ keyword: "锂电池" }).ok).toBe(true);
    expect(task.validateInput({ keyword: "  " }).ok).toBe(false);
    expect(task.validateInput({}).ok).toBe(false);
  });
  it("plan 产出两段：已发生 + 意向", async () => {
    const v = task.validateInput({ keyword: "锂电池" });
    if (!v.ok) throw new Error(v.error);
    const plan = await task.plan(v.value, deps);
    expect(plan.units).toHaveLength(2);
    expect(plan.units[0].brief).toContain("买方");
    expect(plan.units[0].brief).toContain("对价");
    expect(plan.units[1].brief).toContain("意向");
    expect(plan.units.every((u) => u.queries.join("").includes("锂电池"))).toBe(true);
    expect(plan.report.title).toContain("锂电池");
  });
});
```

- [ ] **Step 2: 验证失败** Run: `npm test -- task-ma` Expected: FAIL

- [ ] **Step 3: 实现 `src/tasks/ma-scan.ts`**

```ts
import type { SectionPlan } from "../pipeline/sections";
import type { InputCheck, PlanDeps, ResearchPlan, ResearchTask } from "./types";

export const maScanTask: ResearchTask = {
  id: "ma-scan",
  label: "投资并购事项追踪",
  validateInput(input: unknown): InputCheck {
    const o = (input ?? {}) as Record<string, unknown>;
    const keyword = typeof o.keyword === "string" ? o.keyword.trim() : "";
    if (!keyword || keyword.length > 100) return { ok: false, error: "keyword 必填且不超过 100 字（行业/企业/产品）" };
    return { ok: true, value: { keyword } };
  },
  async plan(input, _deps: PlanDeps): Promise<ResearchPlan> {
    const kw = String(input.keyword);
    const units: SectionPlan[] = [
      {
        idx: 1,
        title: "已发生并购/投资事项",
        brief: `检索与「${kw}」相关、已公告或已完成的并购/投资交易，逐笔列出：卖方、买方(或投资方)、标的公司、交易时间、收购/投资比例、交易对价及估值（市盈率/EV-EBITDA/市销率，或对价与标的财务数据）、交易方案与交易过程。`,
        queries: [`${kw} 并购 收购 交易`, `${kw} 投资 估值 对价`, `${kw} 收购 公告`],
      },
      {
        idx: 2,
        title: "并购意向与潜在买家",
        brief: `检索对「${kw}」（该行业或产品）曾公开表达过收购/投资兴趣的企业，列出企业名称、表达兴趣的时间与背景、相关表态出处。`,
        queries: [`${kw} 拟收购 意向`, `${kw} 有意 投资 布局`, `${kw} 战略 并购 计划`],
      },
    ];
    return { units, report: { title: `投资并购事项追踪 · ${kw}`, subtitle: "已发生事项 + 并购意向", notices: [] } };
  },
};
```

- [ ] **Step 4: 验证通过** Run: `npm test -- task-ma` Expected: 2 passed

- [ ] **Step 5: Commit**
```bash
git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI add research-backend/src/tasks/ma-scan.ts research-backend/tests/task-ma.test.ts
git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI commit -m "feat(backend): ma-scan task (#6)"
```

---

### Task 6: pe-portfolio 任务（#9）

**Files:** Replace `src/tasks/pe-portfolio.ts`、Create `tests/task-pe.test.ts`

- [ ] **Step 1: 写测试 `tests/task-pe.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { pePortfolioTask as task } from "../src/tasks/pe-portfolio";
import { MockLlm, MockSearch } from "../src/providers/mock";

const deps = { primary: new MockLlm(), verifier: new MockLlm(), search: new MockSearch() };

describe("pe-portfolio", () => {
  it("validateInput 校验 fund", () => {
    expect(task.validateInput({ fund: "高瓴资本" }).ok).toBe(true);
    expect(task.validateInput({ fund: "" }).ok).toBe(false);
  });
  it("plan 产出三段概览/明细/动态", async () => {
    const v = task.validateInput({ fund: "高瓴资本" });
    if (!v.ok) throw new Error(v.error);
    const plan = await task.plan(v.value, deps);
    expect(plan.units).toHaveLength(3);
    const titles = plan.units.map((u) => u.title).join();
    expect(titles).toContain("概览");
    expect(titles).toContain("明细");
    expect(plan.units.some((u) => u.brief.includes("财务表现"))).toBe(true);
    expect(plan.units.every((u) => u.queries.join("").includes("高瓴资本"))).toBe(true);
    expect(plan.report.title).toContain("高瓴资本");
  });
});
```

- [ ] **Step 2: 验证失败** Run: `npm test -- task-pe` Expected: FAIL

- [ ] **Step 3: 实现 `src/tasks/pe-portfolio.ts`**

```ts
import type { SectionPlan } from "../pipeline/sections";
import type { InputCheck, PlanDeps, ResearchPlan, ResearchTask } from "./types";

export const pePortfolioTask: ResearchTask = {
  id: "pe-portfolio",
  label: "私募基金 Portfolio 统计",
  validateInput(input: unknown): InputCheck {
    const o = (input ?? {}) as Record<string, unknown>;
    const fund = typeof o.fund === "string" ? o.fund.trim() : "";
    if (!fund || fund.length > 100) return { ok: false, error: "fund 必填且不超过 100 字（基金/机构名）" };
    return { ok: true, value: { fund } };
  },
  async plan(input, _deps: PlanDeps): Promise<ResearchPlan> {
    const fund = String(input.fund);
    const units: SectionPlan[] = [
      {
        idx: 1,
        title: "基金与组合概览",
        brief: `介绍「${fund}」的基本情况、投资策略与重点行业，并概述其已知投资组合（Portfolio）的整体规模与分布。`,
        queries: [`${fund} 投资组合 portfolio`, `${fund} 投资策略 重点行业`],
      },
      {
        idx: 2,
        title: "主要被投/收购项目明细",
        brief: `逐个列出「${fund}」主要投资或收购的企业（Portfolio 公司），每个给出：投资/收购时间、背景、交易价格或估值、标的公司的财务表现与经营近况。`,
        queries: [`${fund} 投资 企业 列表`, `${fund} 收购 估值 交易`, `${fund} 被投企业 财务`],
      },
      {
        idx: 3,
        title: "近期动态与退出",
        brief: `检索「${fund}」近期的新增投资、增资、退出（IPO/并购退出）、市场拓展与投资成果。`,
        queries: [`${fund} 近期 投资 退出`, `${fund} IPO 退出 回报`],
      },
    ];
    return { units, report: { title: `私募基金 Portfolio · ${fund}`, subtitle: "组合概览 + 项目明细 + 近期动态", notices: [] } };
  },
};
```

- [ ] **Step 4: 验证通过** Run: `npm test -- task-pe` Expected: 2 passed

- [ ] **Step 5: 全量回归** Run: `npm test` Expected: 全绿（含 registry 4 类、三新任务、一期全部）

- [ ] **Step 6: Commit**
```bash
git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI add research-backend/src/tasks/pe-portfolio.ts research-backend/tests/task-pe.test.ts
git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI commit -m "feat(backend): pe-portfolio task (#9)"
```

---

### Task 7: run.ts 泛化（用 registry）

**Files:** Modify `src/pipeline/run.ts`、Create `tests/pipeline-multi.test.ts`

- [ ] **Step 1: 写测试 `tests/pipeline-multi.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { Db } from "../src/db";
import { runJob } from "../src/pipeline/run";
import { MockLlm } from "../src/providers/mock";

function deps(db: Db) {
  return { db, primary: new MockLlm(), verifier: new MockLlm(), search: undefined, jobTimeoutMs: 60_000 };
}

describe("runJob 多任务", () => {
  it("investor-tracking 跑到 done，units=对象数", async () => {
    const db = new Db(":memory:");
    const job = db.createResearchJob("investor-tracking", "投资人动向 · 2", JSON.stringify({ names: ["红杉", "高瓴"], period: "近一个月" }));
    await runJob(job.id, deps(db));
    const got = db.getJob(job.id)!;
    expect(got.status).toBe("done");
    expect(db.listSections(job.id)).toHaveLength(2);
    expect(db.getReport(job.id)).toContain("投资人");
  });
  it("ma-scan 跑到 done，2 段", async () => {
    const db = new Db(":memory:");
    const job = db.createResearchJob("ma-scan", "并购 · 锂电", JSON.stringify({ keyword: "锂电" }));
    await runJob(job.id, deps(db));
    expect(db.getJob(job.id)!.status).toBe("done");
    expect(db.listSections(job.id)).toHaveLength(2);
  });
  it("pe-portfolio 跑到 done，3 段", async () => {
    const db = new Db(":memory:");
    const job = db.createResearchJob("pe-portfolio", "PE · 高瓴", JSON.stringify({ fund: "高瓴" }));
    await runJob(job.id, deps(db));
    expect(db.getJob(job.id)!.status).toBe("done");
    expect(db.listSections(job.id)).toHaveLength(3);
  });
  it("diligence 经 registry 仍跑通（回归）", async () => {
    const db = new Db(":memory:");
    const job = db.createJob("测试公司");
    await runJob(job.id, deps(db));
    const got = db.getJob(job.id)!;
    expect(got.status).toBe("done");
    expect(db.listSections(job.id)).toHaveLength(7);
  });
  it("未知 task_type → failed", async () => {
    const db = new Db(":memory:");
    const job = db.createResearchJob("bogus", "x", "{}");
    await runJob(job.id, deps(db));
    expect(db.getJob(job.id)!.status).toBe("failed");
  });
  it("plan 阶段抛错 → failed", async () => {
    const db = new Db(":memory:");
    // diligence plan 需要实体确认；用会抛错的 primary
    const job = db.createJob("X");
    const badPrimary = new MockLlm([{ match: "确认公司主体", reply: "不是JSON" }]);
    await runJob(job.id, { db, primary: badPrimary, verifier: new MockLlm(), search: undefined, jobTimeoutMs: 60_000 });
    expect(db.getJob(job.id)!.status).toBe("failed");
  });
});
```

- [ ] **Step 2: 验证失败** Run: `npm test -- pipeline-multi` Expected: FAIL

- [ ] **Step 3: 改 `src/pipeline/run.ts`** —— 替换 import 与编排骨架：

把顶部：
```ts
import { resolveEntity } from "./entity";
import { assembleReport } from "./report";
import { draftSection, type SectionDraft } from "./research";
import { buildPlan, type SectionPlan } from "./sections";
import { verifySection, type VerifyResult } from "./verify";
```
改为：
```ts
import { assembleReport } from "./report";
import { draftSection, type SectionDraft } from "./research";
import type { SectionPlan } from "./sections";
import { verifySection, type VerifyResult } from "./verify";
import { getTask } from "../tasks/registry";
```

把 `try {` 内「实体确认 + buildPlan」这段：
```ts
    db.updateJob(jobId, { status: "running", stage: "entity" });
    const entity = await resolveEntity(job.company, job.notes ?? undefined, primary, search);

    db.updateJob(jobId, { stage: "plan" });
    const plans = buildPlan(entity.canonicalName, entity.isManufacturing);
```
替换为：
```ts
    db.updateJob(jobId, { status: "running", stage: "plan" });
    const task = getTask(job.task_type);
    if (!task) throw new Error(`未知研究任务类型：${job.task_type}`);
    const input = job.input_json ? (JSON.parse(job.input_json) as Record<string, unknown>) : {};
    const { units: plans, report } = await task.plan(input, { primary, verifier, search });
```

把结尾 `assembleReport({ entity, company: job.company, notes: job.notes ?? undefined, sections: verified, generatedAt: ... })` 改为：
```ts
    const html = assembleReport({
      title: report.title,
      subtitle: report.subtitle,
      notices: report.notices,
      sections: verified,
      generatedAt: new Date(now()).toISOString().slice(0, 10),
    });
```
（中间 research/verify 循环、degrade/retry/timeout 全部不变；`plans` 仍是 SectionPlan[]。`verifier` 现在也传入 deps，已在 PipelineDeps 中存在。）

- [ ] **Step 4: 验证通过** Run: `npm test -- pipeline-multi` Expected: 6 passed。再 `npm test -- pipeline`（一期集成测试）确认旧用例仍绿（旧 pipeline.test.ts 用 createJob → diligence，应通过）。

- [ ] **Step 5: 全量回归 + 构建** Run: `npm test && npm run build` Expected: 全绿 + tsc 干净

- [ ] **Step 6: Commit**
```bash
git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI add research-backend/src/pipeline/run.ts research-backend/tests/pipeline-multi.test.ts
git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI commit -m "feat(backend): generalize runJob via task registry (diligence+3 new types)"
```

---

### Task 8: routes.ts 泛化（{taskType,input} + 兼容 + 过滤）

**Files:** Modify `src/routes.ts`、`tests/api.test.ts`

- [ ] **Step 1: 追加测试** 在 `tests/api.test.ts` 末尾 `});` 前补：

```ts
  it("POST /jobs 受理 {taskType,input}", async () => {
    const { app, auth, db, enqueued } = setup();
    const res = await app.request("/jobs", { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ taskType: "ma-scan", input: { keyword: "锂电池" } }) });
    expect(res.status).toBe(201);
    const { jobId } = await res.json();
    expect(db.getJob(jobId)!.task_type).toBe("ma-scan");
    expect(enqueued).toContain(jobId);
  });
  it("POST /jobs 旧 {companyName} 兼容为 diligence", async () => {
    const { app, auth, db } = setup();
    const res = await app.request("/jobs", { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ companyName: "宁德时代" }) });
    const { jobId } = await res.json();
    expect(db.getJob(jobId)!.task_type).toBe("diligence");
  });
  it("POST /jobs 未知 taskType → 400", async () => {
    const { app, auth } = setup();
    const res = await app.request("/jobs", { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ taskType: "bogus", input: {} }) });
    expect(res.status).toBe(400);
  });
  it("POST /jobs input 非法 → 400", async () => {
    const { app, auth } = setup();
    const res = await app.request("/jobs", { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ taskType: "investor-tracking", input: { names: "" } }) });
    expect(res.status).toBe(400);
  });
  it("GET /jobs?taskType= 过滤", async () => {
    const { app, auth, db } = setup();
    db.createJob("公司X");
    db.createResearchJob("ma-scan", "并购 · 锂电", JSON.stringify({ keyword: "锂电" }));
    const all = await (await app.request("/jobs", { headers: auth })).json();
    const ma = await (await app.request("/jobs?taskType=ma-scan", { headers: auth })).json();
    expect(all.jobs.length).toBe(2);
    expect(ma.jobs.length).toBe(1);
  });
```

- [ ] **Step 2: 验证失败** Run: `npm test -- api` Expected: FAIL

- [ ] **Step 3: 改 `src/routes.ts`** —— 顶部加 `import { getTask } from "./tasks/registry";`。把 `app.post("/jobs", ...)` 整体替换为：

```ts
  app.post("/jobs", async (c) => {
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    // 兼容旧 {companyName, notes}
    let taskType: string;
    let rawInput: unknown;
    if (body && typeof body.companyName === "string") {
      taskType = "diligence";
      rawInput = { company: body.companyName, notes: body.notes };
    } else {
      taskType = typeof body?.taskType === "string" ? body.taskType : "";
      rawInput = body?.input;
    }
    const task = getTask(taskType);
    if (!task) return c.json({ error: `未知任务类型：${taskType || "(空)"}` }, 400);
    const v = task.validateInput(rawInput);
    if (!v.ok) return c.json({ error: v.error }, 400);
    const title = deriveTitle(taskType, v.value);
    const job = opts.db.createResearchJob(taskType, title, JSON.stringify(v.value));
    opts.enqueue(job.id);
    return c.json({ jobId: job.id }, 201);
  });
```

在文件内（createApp 外或内，模块级）加标题派生：
```ts
function deriveTitle(taskType: string, input: Record<string, unknown>): string {
  if (taskType === "diligence") return String(input.company);
  if (taskType === "investor-tracking") return `投资人动向 · ${(input.names as string[]).length} 个对象`;
  if (taskType === "ma-scan") return `并购追踪 · ${input.keyword}`;
  if (taskType === "pe-portfolio") return `PE 组合 · ${input.fund}`;
  return taskType;
}
```

把 `app.get("/jobs", ...)` 改为支持过滤：
```ts
  app.get("/jobs", (c) => {
    const taskType = c.req.query("taskType");
    return c.json({ jobs: opts.db.listJobs(taskType).map(summary) });
  });
```
（`summary` 增加 `taskType: j.task_type` 字段，便于前端区分。）

- [ ] **Step 4: 验证通过** Run: `npm test -- api` Expected: 全部通过（含新增 5 项 + 旧 6 项）

- [ ] **Step 5: 全量回归 + 构建 + mock 三类型冒烟** Run:
```bash
cd /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI/research-backend && npm test && npm run build
```
再手动 mock 冒烟（确认三类型经 HTTP 跑到 done）：
```bash
BACKEND_API_KEY=dev PRIMARY_PROVIDER=mock VERIFIER_PROVIDER=mock SEARCH_PROVIDER=mock DB_PATH=:memory: npx tsx src/index.ts > /tmp/p2-smoke.log 2>&1 &
SRV=$!; sleep 3
for body in '{"taskType":"investor-tracking","input":{"names":"红杉\n高瓴"}}' '{"taskType":"ma-scan","input":{"keyword":"锂电池"}}' '{"taskType":"pe-portfolio","input":{"fund":"高瓴资本"}}'; do
  curl -s -X POST localhost:8990/jobs -H 'Authorization: Bearer dev' -H 'Content-Type: application/json' -d "$body" >/dev/null
done
sleep 5
curl -s "localhost:8990/jobs" -H 'Authorization: Bearer dev' | python3 -c "import sys,json;[print(j['company'],j['status'],j['progress']) for j in json.load(sys.stdin)['jobs']]"
kill $SRV 2>/dev/null
```
Expected: 三单均 done（progress 与各自段数一致）。

- [ ] **Step 6: Commit**
```bash
git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI add research-backend/src/routes.ts research-backend/tests/api.test.ts
git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI commit -m "feat(backend): /jobs accepts {taskType,input} + back-compat + taskType filter"
```

---

### Task 9: portal 通用研究代理路由

**Files:** Create `portal-v2/app/api/research/jobs/route.ts`、`portal-v2/app/api/research/jobs/[jobId]/route.ts`、`portal-v2/app/api/research/jobs/[jobId]/report/route.ts`、`portal-v2/tests/research-proxy.test.ts`

复用一期 `lib/backend-proxy.ts`（已存在，无需改）。

- [ ] **Step 1: 写测试 `portal-v2/tests/research-proxy.test.ts`**

```ts
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); });

function stubEnv() {
  vi.stubEnv("RESEARCH_BACKEND_URL", "https://backend.example.com");
  vi.stubEnv("BACKEND_API_KEY", "sk");
}

describe("research jobs proxy", () => {
  it("未登录 GET → 401", async () => {
    vi.doMock("@/lib/auth-server", () => ({ isAuthenticated: async () => false }));
    const { GET } = await import("@/app/api/research/jobs/route");
    expect((await GET(new Request("http://x/api/research/jobs"))).status).toBe(401);
  });
  it("已登录 GET 透传 taskType 查询", async () => {
    stubEnv();
    vi.doMock("@/lib/auth-server", () => ({ isAuthenticated: async () => true }));
    const fetchMock = vi.fn(async (url: string) => { expect(url).toBe("https://backend.example.com/jobs?taskType=ma-scan"); return Response.json({ jobs: [] }); });
    vi.stubGlobal("fetch", fetchMock);
    const { GET } = await import("@/app/api/research/jobs/route");
    const res = await GET(new Request("http://x/api/research/jobs?taskType=ma-scan"));
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalled();
  });
  it("已登录 POST 透传 body", async () => {
    stubEnv();
    vi.doMock("@/lib/auth-server", () => ({ isAuthenticated: async () => true }));
    const fetchMock = vi.fn(async (_u: string, init: RequestInit) => { expect(init.method).toBe("POST"); expect(String(init.body)).toContain("ma-scan"); return Response.json({ jobId: "1" }, { status: 201 }); });
    vi.stubGlobal("fetch", fetchMock);
    const { POST } = await import("@/app/api/research/jobs/route");
    const res = await POST(new Request("http://x/api/research/jobs", { method: "POST", body: JSON.stringify({ taskType: "ma-scan", input: { keyword: "锂电" } }) }));
    expect(res.status).toBe(201);
  });
  it("未登录 POST → 401", async () => {
    vi.doMock("@/lib/auth-server", () => ({ isAuthenticated: async () => false }));
    const { POST } = await import("@/app/api/research/jobs/route");
    expect((await POST(new Request("http://x/api/research/jobs", { method: "POST", body: "{}" }))).status).toBe(401);
  });
});
```

- [ ] **Step 2: 验证失败** Run（portal-v2 内）: `npx vitest run research-proxy` Expected: FAIL

- [ ] **Step 3: 实现 `app/api/research/jobs/route.ts`**

```ts
import { NextRequest } from "next/server";
import { isAuthenticated } from "@/lib/auth-server";
import { proxyBackend } from "@/lib/backend-proxy";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest | Request) {
  if (!(await isAuthenticated())) return Response.json({ error: "未授权，请先登录" }, { status: 401 });
  const taskType = new URL(request.url).searchParams.get("taskType");
  return proxyBackend(`/jobs${taskType ? `?taskType=${encodeURIComponent(taskType)}` : ""}`);
}

export async function POST(request: NextRequest | Request) {
  if (!(await isAuthenticated())) return Response.json({ error: "未授权，请先登录" }, { status: 401 });
  const body = await request.text();
  return proxyBackend("/jobs", { method: "POST", body });
}
```

- [ ] **Step 4: 实现 `app/api/research/jobs/[jobId]/route.ts`**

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

- [ ] **Step 5: 实现 `app/api/research/jobs/[jobId]/report/route.ts`**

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

- [ ] **Step 6: 验证通过** Run: `npx vitest run` Expected: 既有 + research-proxy 全过

- [ ] **Step 7: Commit**
```bash
git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI add portal-v2/app/api/research portal-v2/tests/research-proxy.test.ts
git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI commit -m "feat(portal): generic research proxy routes (auth + forward)"
```

---

### Task 10: portal 通用研究工作台 + 报告页 + 首页卡片

**Files:** Create `portal-v2/lib/research-tasks.ts`、`portal-v2/components/ResearchPanel.tsx`、`portal-v2/app/research/[taskType]/page.tsx`、`portal-v2/app/research/[taskType]/[jobId]/page.tsx`；Modify `portal-v2/app/page.tsx`。复用一期 `components/ReportViewer.tsx`。

- [ ] **Step 1: 创建 `lib/research-tasks.ts`**（client 安全的纯配置）

```ts
export interface TaskField {
  name: string;
  label: string;
  placeholder: string;
  type: "text" | "textarea";
  required?: boolean;
}
export interface TaskConfig {
  id: string;
  title: string;
  kicker: string;
  intro: string;
  fields: TaskField[];
  /** 从表单值组装后端 input */
  buildInput: (form: Record<string, string>) => Record<string, unknown>;
}

export const RESEARCH_TASKS: Record<string, TaskConfig> = {
  "investor-tracking": {
    id: "investor-tracking",
    title: "投资人 & LP 动向追踪",
    kicker: "动向追踪",
    intro: "录入投资人/LP 名录（每行一个），研究 Agent 定期联网检索其新增投资、市场拓展、撤资与投资成果，交叉校验后输出动态汇总报告。",
    fields: [
      { name: "names", label: "名录（每行一个）*", placeholder: "红杉中国\n高瓴资本\nIDG资本", type: "textarea", required: true },
      { name: "period", label: "追踪周期（选填）", placeholder: "近一个月", type: "text" },
    ],
    buildInput: (f) => ({ names: f.names, period: f.period || undefined }),
  },
  "ma-scan": {
    id: "ma-scan",
    title: "投资并购事项追踪",
    kicker: "并购抓取",
    intro: "输入行业 / 企业 / 产品关键词，研究 Agent 抓取已发生的并购投资事项（买卖方/标的/对价/估值/方案）与潜在并购意向，交叉校验后输出汇报。",
    fields: [
      { name: "keyword", label: "关键词（行业/企业/产品）*", placeholder: "锂电池", type: "text", required: true },
    ],
    buildInput: (f) => ({ keyword: f.keyword }),
  },
  "pe-portfolio": {
    id: "pe-portfolio",
    title: "私募基金 Portfolio 统计",
    kicker: "组合统计",
    intro: "输入基金 / 机构名，研究 Agent 梳理其投资组合（被投/收购企业的时间、背景、价格、财务表现）与近期动态，交叉校验后输出报告。",
    fields: [
      { name: "fund", label: "基金 / 机构名 *", placeholder: "高瓴资本", type: "text", required: true },
    ],
    buildInput: (f) => ({ fund: f.fund }),
  },
};
```

- [ ] **Step 2: 创建 `components/ResearchPanel.tsx`**（client；基于一期 DiligencePanel 改造为按 TaskConfig 渲染）

```tsx
"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { TaskConfig } from "@/lib/research-tasks";

interface JobSummary { id: string; company: string; status: "queued" | "running" | "done" | "failed"; stage: string | null; progress: number; createdAt: string; }
const STATUS_LABEL: Record<JobSummary["status"], string> = { queued: "排队中", running: "研究中", done: "已完成", failed: "失败" };

export default function ResearchPanel({ task }: { task: TaskConfig }) {
  const [form, setForm] = useState<Record<string, string>>({});
  const [jobs, setJobs] = useState<JobSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`/api/research/jobs?taskType=${task.id}`);
      if (res.ok) setJobs((await res.json()).jobs ?? []);
    } catch { /* 忽略，下周期重试 */ }
  }, [task.id]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    const active = jobs.some((j) => j.status === "queued" || j.status === "running");
    if (active && !timer.current) timer.current = setInterval(() => void refresh(), 5000);
    if (!active && timer.current) { clearInterval(timer.current); timer.current = null; }
    return () => { if (timer.current) { clearInterval(timer.current); timer.current = null; } };
  }, [jobs, refresh]);

  const requiredOk = task.fields.filter((f) => f.required).every((f) => (form[f.name] ?? "").trim());

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!requiredOk) return;
    setError(""); setBusy(true);
    try {
      const res = await fetch("/api/research/jobs", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ taskType: task.id, input: task.buildInput(form) }),
      });
      if (!res.ok) { setError((await res.json().catch(() => ({}))).error ?? "提交失败，请稍后重试"); return; }
      setForm({}); await refresh();
    } finally { setBusy(false); }
  }

  const inputStyle = { width: "100%", padding: "10px 13px", borderRadius: 10, fontSize: 14, border: "1px solid var(--border)", background: "var(--surface)" } as const;

  return (
    <div style={{ marginTop: 28 }}>
      <form onSubmit={submit} className="rounded-[18px] p-6" style={{ background: "var(--surface)", border: "1px solid var(--border)", boxShadow: "0 18px 36px -26px rgba(15,27,48,.18)" }}>
        <div className="flex flex-col gap-4">
          {task.fields.map((f) => (
            <div key={f.name}>
              <label className="block mb-1.5" style={{ fontSize: 12, color: "var(--muted)" }}>{f.label}</label>
              {f.type === "textarea" ? (
                <textarea style={{ ...inputStyle, minHeight: 96, resize: "vertical" }} value={form[f.name] ?? ""} onChange={(e) => setForm({ ...form, [f.name]: e.target.value })} placeholder={f.placeholder} />
              ) : (
                <input style={inputStyle} value={form[f.name] ?? ""} onChange={(e) => setForm({ ...form, [f.name]: e.target.value })} placeholder={f.placeholder} maxLength={200} />
              )}
            </div>
          ))}
          <div>
            <button type="submit" disabled={busy || !requiredOk} className="font-semibold" style={{ padding: "10px 22px", borderRadius: 10, border: "none", cursor: "pointer", background: "var(--navy)", color: "#fff", opacity: busy || !requiredOk ? 0.55 : 1 }}>
              {busy ? "提交中…" : "发起研究"}
            </button>
          </div>
        </div>
        {error && <p style={{ color: "#a13030", fontSize: 13, marginTop: 10 }}>{error}</p>}
      </form>

      <div className="rounded-[18px] mt-5 overflow-hidden" style={{ border: "1px solid var(--border)", background: "var(--surface)" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
          <thead><tr style={{ background: "#f4f6fb", color: "var(--muted)", fontSize: 12, textAlign: "left" }}>
            <th style={{ padding: "10px 16px" }}>任务</th><th style={{ padding: "10px 16px" }}>状态</th><th style={{ padding: "10px 16px" }}>进度</th><th style={{ padding: "10px 16px" }}>发起时间</th><th style={{ padding: "10px 16px" }}></th>
          </tr></thead>
          <tbody>
            {jobs.length === 0 && (<tr><td colSpan={5} style={{ padding: "22px 16px", color: "var(--muted)" }}>尚无任务，填写上方表单发起第一单。</td></tr>)}
            {jobs.map((j) => (
              <tr key={j.id} style={{ borderTop: "1px solid var(--border)" }}>
                <td style={{ padding: "11px 16px", fontWeight: 600 }}>{j.company}</td>
                <td style={{ padding: "11px 16px" }}>{STATUS_LABEL[j.status]}{j.status === "running" && j.stage ? <span style={{ color: "var(--muted)", fontSize: 12 }}>（{j.stage}）</span> : null}</td>
                <td style={{ padding: "11px 16px" }} className="num">{j.progress} 段</td>
                <td style={{ padding: "11px 16px", color: "var(--muted)" }} className="num">{j.createdAt.slice(0, 16).replace("T", " ")}</td>
                <td style={{ padding: "11px 16px", textAlign: "right" }}>{j.status === "done" ? <Link href={`/research/${task.id}/${j.id}`} style={{ color: "var(--navy)", fontWeight: 600 }}>查看报告 →</Link> : j.status === "failed" ? <span style={{ color: "#a13030", fontSize: 12 }}>失败，可重提</span> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
```

- [ ] **Step 3: 创建 `app/research/[taskType]/page.tsx`**

```tsx
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { isAuthenticated } from "@/lib/auth-server";
import { RESEARCH_TASKS } from "@/lib/research-tasks";
import ResearchPanel from "@/components/ResearchPanel";
import LogoutButton from "@/components/LogoutButton";
import { BrandMark } from "@/components/icons";

export const dynamic = "force-dynamic";

export default async function ResearchPage({ params }: { params: Promise<{ taskType: string }> }) {
  if (!(await isAuthenticated())) redirect("/login");
  const { taskType } = await params;
  const task = RESEARCH_TASKS[taskType];
  if (!task) notFound();
  return (
    <>
      <header className="sticky top-0 z-20" style={{ background: "rgba(244,246,251,.82)", backdropFilter: "blur(12px)", borderBottom: "1px solid var(--border)" }}>
        <div className="mx-auto flex items-center justify-between" style={{ maxWidth: 1180, padding: "14px 28px" }}>
          <Link href="/" className="flex items-center gap-3 font-semibold tracking-tight"><BrandMark /> RE-Fund-AI</Link>
          <LogoutButton />
        </div>
      </header>
      <main className="mx-auto" style={{ maxWidth: 1180, padding: "38px 28px 60px" }}>
        <div style={{ fontSize: 12, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--blue)", fontWeight: 600 }}>{task.kicker}</div>
        <h1 className="font-semibold tracking-tight" style={{ fontSize: 30, margin: "10px 0 8px" }}>{task.title}</h1>
        <p style={{ color: "var(--muted)", maxWidth: "66ch", lineHeight: 1.7, fontSize: 15 }}>{task.intro}</p>
        <ResearchPanel task={task} />
      </main>
    </>
  );
}
```

- [ ] **Step 4: 创建 `app/research/[taskType]/[jobId]/page.tsx`**

```tsx
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { isAuthenticated } from "@/lib/auth-server";
import { RESEARCH_TASKS } from "@/lib/research-tasks";
import ReportViewer from "@/components/ReportViewer";
import LogoutButton from "@/components/LogoutButton";
import { BrandMark } from "@/components/icons";

export const dynamic = "force-dynamic";

export default async function ResearchReportPage({ params }: { params: Promise<{ taskType: string; jobId: string }> }) {
  if (!(await isAuthenticated())) redirect("/login");
  const { taskType, jobId } = await params;
  if (!RESEARCH_TASKS[taskType]) notFound();
  return (
    <>
      <header className="sticky top-0 z-20" style={{ background: "rgba(244,246,251,.82)", backdropFilter: "blur(12px)", borderBottom: "1px solid var(--border)" }}>
        <div className="mx-auto flex items-center justify-between" style={{ maxWidth: 1180, padding: "14px 28px" }}>
          <Link href="/" className="flex items-center gap-3 font-semibold tracking-tight"><BrandMark /> RE-Fund-AI</Link>
          <div className="flex items-center gap-4">
            <Link href={`/research/${taskType}`} style={{ fontSize: 13, color: "var(--navy)", fontWeight: 600 }}>← 返回任务列表</Link>
            <LogoutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto" style={{ maxWidth: 1180, padding: "30px 28px 60px" }}>
        <ReportViewer jobId={jobId} apiBase={`/api/research/jobs`} />
      </main>
    </>
  );
}
```

> 注：一期 `ReportViewer` 硬编码 `/api/diligence/jobs/${jobId}`。需让它支持 `apiBase` prop。见 Step 5。

- [ ] **Step 5: 改 `components/ReportViewer.tsx` 支持 apiBase**（默认值保持一期 diligence 行为不变）

把签名 `export default function ReportViewer({ jobId }: { jobId: string })` 改为：
```tsx
export default function ReportViewer({ jobId, apiBase = "/api/diligence/jobs" }: { jobId: string; apiBase?: string }) {
```
并把内部两处 `\`/api/diligence/jobs/${jobId}\`` 与 `\`/api/diligence/jobs/${jobId}/report\`` 改为 `\`${apiBase}/${jobId}\`` 与 `\`${apiBase}/${jobId}/report\``。一期 `/diligence/[jobId]/page.tsx` 不传 apiBase → 行为不变。

- [ ] **Step 6: 改 `app/page.tsx` 加三张研究卡** —— 在 `<DiligenceCard />` 之后插入：
```tsx
          <ResearchCard href="/research/investor-tracking" title="投资人 & LP 动向追踪" tag="#5" desc="录入投资人/LP 名录，定期联网追踪新增投资、市场拓展、撤资与投资成果，交叉校验输出动态汇报。" pills={["名录批量", "定期追踪", "双模型校验"]} />
          <ResearchCard href="/research/ma-scan" title="投资并购事项追踪" tag="#6" desc="按行业/企业/产品关键词抓取已发生并购事项（买卖方/对价/估值/方案）与并购意向。" pills={["关键词抓取", "对价/估值", "并购意向"]} />
          <ResearchCard href="/research/pe-portfolio" title="私募基金 Portfolio 统计" tag="#9" desc="梳理基金投资组合：被投/收购企业的时间、背景、价格、财务表现与近期动态。" pills={["组合梳理", "交易明细", "近期动态"]} />
```
并在文件底部（DiligenceCard 之后）追加通用卡片组件：
```tsx
function ResearchCard({ href, title, tag, desc, pills }: { href: string; title: string; tag: string; desc: string; pills: string[] }) {
  return (
    <Link href={href} className="group relative block overflow-hidden rounded-[18px] p-6 transition hover:-translate-y-[3px]"
      style={{ background: "var(--surface)", border: "1px solid var(--border)", boxShadow: "0 18px 36px -26px rgba(15,27,48,.18)" }}>
      <div className="flex items-start justify-between gap-3">
        <div className="font-semibold tracking-tight" style={{ fontSize: 16, lineHeight: 1.25 }}>{title}</div>
        <span className="num" style={{ fontSize: 11, color: "var(--navy)", background: "#eaf1fb", border: "1px solid #d8e6f7", borderRadius: 999, padding: "3px 9px" }}>{tag}</span>
      </div>
      <p style={{ color: "var(--muted)", fontSize: 13, lineHeight: 1.6, margin: "10px 0 14px", maxWidth: "46ch" }}>{desc}</p>
      <div className="flex flex-wrap gap-[7px]">
        {pills.map((p) => (<span key={p} style={{ fontSize: 11.5, color: "#3a4860", background: "#f1f4fa", border: "1px solid #e6ecf5", borderRadius: 7, padding: "4px 9px" }}>{p}</span>))}
      </div>
      <span className="absolute flex items-center gap-1.5 font-semibold" style={{ right: 22, bottom: 22, fontSize: 13, color: "var(--navy)" }}>进入 <Arrow /></span>
    </Link>
  );
}
```

- [ ] **Step 7: 构建 + 本地全链路冒烟**
```bash
cd /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI/portal-v2 && APP_PASSWORD=x AUTH_SECRET=y npm run build
```
Expected: 编译通过，路由表含 `ƒ /research/[taskType]`、`ƒ /research/[taskType]/[jobId]`、`ƒ /api/research/jobs(...)`。
本地冒烟（两终端：mock 后端 + portal dev，登录后逐个 taskType 发起 → done → 看报告）。

- [ ] **Step 8: Commit**
```bash
git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI add portal-v2/lib/research-tasks.ts portal-v2/components/ResearchPanel.tsx portal-v2/components/ReportViewer.tsx portal-v2/app/research portal-v2/app/page.tsx
git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI commit -m "feat(portal): generic research workbench + 3 home cards (#5/#6/#9)"
```

---

### Task 11: 部署上线 + OSStack 收尾

**Files:** Modify `docs/PHASE1_DILIGENCE_PLAN.md`（或新建 `docs/PHASE2_RESEARCH_PLAN.md` 看板镜像）

- [ ] **Step 1: 最终全量回归**
```bash
cd /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI/research-backend && npm test && npm run build
cd /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI/portal-v2 && npx vitest run && npm run build
```
Expected: 后端全绿 + tsc 干净；portal 全绿 + next build 通过。

- [ ] **Step 2: 重启本地后端（加载新代码）+ 确认隧道仍在**
```bash
pkill -f "tsx src/index.ts"; sleep 1
cd /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI/research-backend
set -a; . ./.env; set +a
nohup npx tsx src/index.ts > /tmp/rf-backend.log 2>&1 &
sleep 4; curl -s localhost:8990/health; echo
# 隧道若已断，重起并更新 EdgeOne env（见一期 memory）：
TURL=$(cat /tmp/rf_tunnel_url.txt 2>/dev/null); curl -s -o /dev/null -w "tunnel %{http_code}\n" "$TURL/health" || echo "需重起 cloudflared 并 edgeone pages env set RESEARCH_BACKEND_URL"
```

- [ ] **Step 3: 重部署 portal**
```bash
cd /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI/portal-v2
edgeone pages deploy -n re-fund-ai -e production -a global
```

- [ ] **Step 4: 公网三类型冒烟（真实 key）** 登录后对每个 taskType POST 一单，轮询到 done，取报告确认非空且含交叉校验徽标。（投资人动向用 2 个对象、并购用一个关键词、PE 用一个基金名。）

- [ ] **Step 5: OSStack 看板收尾**
```bash
OS=/Volumes/AIMATE_WORK/Developer/osstack/packages/cli/dist/bin.js
node "$OS" kanban move card_df1fe480 done "编码完成"
node "$OS" kanban move card_40c13f8a done "测试验证通过"
node "$OS" kanban move card_31170df1 done "EdgeOne 上线 + 三类型公网冒烟"
node "$OS" kanban move card_d8c34848 done "设计交付"
```

- [ ] **Step 6: 看板镜像文档 + Commit + Push**
新建 `docs/PHASE2_RESEARCH_PLAN.md`（参照 PHASE1 文档：来源、范围#5/#6/#9、生命周期 4 卡均 ☑、二期产物清单、三期备忘 #7/#8/#3）。
```bash
git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI add docs/PHASE2_RESEARCH_PLAN.md
git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI commit -m "docs: phase-2 research platform OSStack lifecycle (#5/#6/#9 shipped)"
git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI push origin main
```

---

## Self-Review

- **Spec 覆盖**：§1 注册表(T3) · §2 db 迁移(T2) · §3 routes(T8) · §4 report 泛化(T1) · §5 portal(T9/T10) · 三任务 #5/#6/#9(T4/T5/T6) · run 泛化(T7) · §6 测试(各任务 TDD + T7 多任务集成 + T8 mock 冒烟) · §7 部署(T11) · §8 OSStack(T11) — 全覆盖。
- **占位符**：T3 Step 4 的三个占位是显式的「Task4-6 替换」策略，非遗漏。
- **类型一致**：`ResearchTask/ResearchPlan/PlanDeps/SectionPlan/JobRow(+task_type/input_json)/ReportInput(新)` 跨 T1-T8 一致；`proxyBackend`/`isAuthenticated`/`ReportViewer(apiBase)` 复用一期签名；`deriveTitle` 与各任务 validateInput 的 value 字段对齐（names/keyword/fund/company）。
- **一期不破**：diligence 全程由其既有测试（report/db/api/pipeline）守护；ReportViewer/diligence 路径默认行为不变。
