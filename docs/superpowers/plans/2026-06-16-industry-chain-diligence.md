# 产业链全景尽调（industry-chain）Implementation Plan

> 来源：《Presentation2.pptx》(数据中心 PRD) Slide 1。新增 research 任务类型 `industry-chain`，复用 Phase 2 的 research-backend 任务注册表与 portal 通用工作台。Slide 2（建模/PPT生成/Dashboard）留后续阶段。

**Goal:** 输入行业（如「数据中心」）→ 拆解上中下游细分领域 → 每个细分领域按 PPTX 给定的 15 维标准框架 + 多区域联网研究、双模型交叉校验 → 产业链全景 A4 报告。

**Architecture:** 纯增量。后端加 `src/tasks/industry-chain.ts`（含 15 维模板常量 + 数据中心内置产业链结构 + 非 DC 行业的 LLM 拆解兜底）并注册；现有 `run.ts`/`report.ts`/队列/provider 层零改动（units 已是通用抽象）。portal 加一个 `TaskConfig` + 首页卡，`/research/[taskType]` 通用页自动适配。

**约定：** 命令在 `RE-Fund-AI/` 内；后端 cwd=`research-backend/`，portal cwd=`portal-v2/`，git 用 `-C` 绝对路径。每任务以 commit 结束，TDD。

---

### Task 1: industry-chain 后端任务类型

**Files:**
- Create: `research-backend/src/tasks/industry-chain.ts`
- Modify: `research-backend/src/tasks/registry.ts`（注册）
- Test: `research-backend/tests/industry-chain.test.ts`

- [ ] **Step 1: 写失败测试 `tests/industry-chain.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { industryChainTask, DIMENSIONS_15 } from "../src/tasks/industry-chain";
import { MockLlm, MockSearch } from "../src/providers/mock";

const deps = () => ({ primary: new MockLlm(), verifier: new MockLlm(), search: new MockSearch() });

describe("industryChainTask.validateInput", () => {
  it("行业必填", () => {
    expect(industryChainTask.validateInput({}).ok).toBe(false);
    expect(industryChainTask.validateInput({ industry: "  " }).ok).toBe(false);
  });
  it("默认区域注入", () => {
    const r = industryChainTask.validateInput({ industry: "数据中心" });
    expect(r.ok).toBe(true);
    if (r.ok) expect(String(r.value.regions)).toContain("北美");
  });
  it("自定义区域透传", () => {
    const r = industryChainTask.validateInput({ industry: "光伏", regions: "中国、欧洲" });
    if (r.ok) expect(r.value.regions).toBe("中国、欧洲");
  });
});

describe("DIMENSIONS_15", () => {
  it("正好 15 维且覆盖关键词", () => {
    expect(DIMENSIONS_15).toHaveLength(15);
    const all = DIMENSIONS_15.join("");
    for (const kw of ["市场规模", "复合增速", "生命周期", "政策", "技术", "壁垒", "毛利", "供需", "竞争格局", "数据中心", "商业落地", "投资机会", "风险", "跟踪"]) {
      expect(all).toContain(kw);
    }
  });
});

describe("industryChainTask.plan", () => {
  it("数据中心走内置结构：概述 + 10 细分领域，标题带【上/中/下游】", async () => {
    const r = industryChainTask.plan({ industry: "数据中心", regions: "中国、北美" }, deps());
    const plan = await r;
    expect(plan.units).toHaveLength(11); // 1 概述 + 10 分支
    expect(plan.units[0].title).toContain("全景");
    const titles = plan.units.map((u) => u.title).join("");
    expect(titles).toContain("【上游】");
    expect(titles).toContain("【中游】");
    expect(titles).toContain("【下游】");
    // 分支 brief 含 15 维与区域
    const b1 = plan.units[1];
    expect(b1.brief).toContain("15");
    expect(b1.brief).toContain("中国、北美");
    expect(plan.report.title).toContain("数据中心");
    expect(plan.report.subtitle).toContain("15 维");
  });

  it("非 DC 行业用 LLM 拆解（mock 返回 branches JSON）", async () => {
    const primary = new MockLlm([
      { match: "拆解", reply: JSON.stringify({ branches: [
        { tier: "上游", name: "多晶硅", detail: "硅料" },
        { tier: "中游", name: "电池片", detail: "PERC/TOPCon" },
        { tier: "下游", name: "电站", detail: "集中式/分布式" },
      ] }) },
    ]);
    const plan = await industryChainTask.plan({ industry: "光伏", regions: "中国" }, { primary, verifier: new MockLlm(), search: new MockSearch() });
    expect(plan.units).toHaveLength(4); // 概述 + 3
    expect(plan.units.map((u) => u.title).join("")).toContain("多晶硅");
  });

  it("LLM 拆解失败时兜底用 DC 结构", async () => {
    const primary = new MockLlm([{ match: "拆解", reply: "不是JSON" }]);
    const plan = await industryChainTask.plan({ industry: "某冷门行业", regions: "中国" }, { primary, verifier: new MockLlm(), search: new MockSearch() });
    expect(plan.units.length).toBeGreaterThan(1);
  });
});
```

- [ ] **Step 2: 验证失败** — `cd research-backend && npm test -- industry-chain` → FAIL

- [ ] **Step 3: 实现 `src/tasks/industry-chain.ts`**

```ts
import type { SectionPlan } from "../pipeline/sections";
import { parseJsonLoose } from "../pipeline/json";
import type { InputCheck, PlanDeps, ResearchPlan, ResearchTask } from "./types";

const DEFAULT_REGIONS = "澳洲、日本、韩国、东南亚、欧洲、中国、北美";

// PPTX 给定的 15 维标准调研提示词（对每个细分领域通用）。{regions} 运行时替换。
export const DIMENSIONS_15 = [
  "分区域市场规模（{regions}）",
  "行业年度复合增速、未来 3-5 年前景预测",
  "行业生命周期阶段（导入/成长/成熟/衰退）",
  "各区域产业政策、能耗/准入限制、区域特征",
  "赛道核心底层技术、迭代周期、下一代技术路线",
  "当前市场热点、政策催化题材",
  "行业核心壁垒（技术/资金/资质/渠道/资源）",
  "产业链价值分配、成本占比、毛利率区间",
  "供需格局、产能缺口/过剩周期",
  "头部厂商竞争格局、市占率排名",
  "对中游数据中心产业的正向/负向影响逻辑",
  "短期商业落地机会（项目、产品、服务）",
  "中长期投资机会（一级股权、二级标的、设备集采）",
  "行业核心风险点（价格周期、供给约束、政策、技术替代）",
  "关键跟踪高频数据指标（出货量、价格、资本开支、订单）",
];

interface Branch { tier: "上游" | "中游" | "下游"; name: string; detail: string }

// 数据中心内置产业链结构（PPTX 保真，10 个细分领域）
const DC_BRANCHES: Branch[] = [
  { tier: "上游", name: "IT核心硬件", detail: "服务器、CPU/GPU 芯片、存储设备/阵列、交换机/光模块/光纤" },
  { tier: "上游", name: "机房机电配套", detail: "UPS/储能/备用发电机、精密空调/液冷成套、机柜/消防/动环监控" },
  { tier: "上游", name: "基础资源与底层软件", detail: "土地、电力配额、运营商骨干带宽、虚拟化/网络安全/运维管理软件" },
  { tier: "中游", name: "工程服务", detail: "机房规划设计、EPC 总包、系统集成施工" },
  { tier: "中游", name: "IDC 运营主体", detail: "电信运营商自有 IDC、第三方中立 IDC、公有云自建智算中心" },
  { tier: "中游", name: "算力增值服务", detail: "机柜托管、GPU 算力租赁、运维外包、异地灾备" },
  { tier: "下游", name: "AI & 互联网", detail: "大模型研发、短视频、电商、网游、搜索平台" },
  { tier: "下游", name: "金融机构", detail: "银行、券商、量化交易、支付保险" },
  { tier: "下游", name: "政府与公共事业", detail: "政务云、能源电网、轨道交通、医疗影像、气象超算" },
  { tier: "下游", name: "实体数字化及其他", detail: "工业互联网、影视渲染、跨境企业、在线教育" },
];

function isDataCenter(industry: string): boolean {
  return /数据中心|算力|idc|data\s*center|datacenter/i.test(industry);
}

function dimBrief(industry: string, branch: Branch, regions: string): string {
  const dims = DIMENSIONS_15.map((d, i) => `${i + 1}. ${d.replace("{regions}", regions)}`).join("\n");
  return `针对「${industry}」产业链${branch.tier}的细分领域【${branch.name}】（含：${branch.detail}），逐项研究以下 15 个维度，给出有数据支撑的结论，缺数据处标注「待核实」：\n${dims}`;
}

function branchUnit(idx: number, industry: string, b: Branch, regions: string): SectionPlan {
  return {
    idx,
    title: `【${b.tier}】${b.name}`,
    brief: dimBrief(industry, b, regions),
    queries: [
      `${industry} ${b.name} 市场规模 增速`,
      `${industry} ${b.name} 竞争格局 龙头 市占率`,
      `${industry} ${b.name} 政策 供需 价格 风险`,
    ],
  };
}

async function decompose(industry: string, deps: PlanDeps): Promise<Branch[]> {
  try {
    const raw = await deps.primary.generate({
      system: "你是产业研究专家。只输出 JSON，不要其他文字。",
      prompt: `把「${industry}」产业链拆解为上游/中游/下游主要细分领域（每游 2-4 个，覆盖核心环节）。输出 JSON：{"branches":[{"tier":"上游或中游或下游","name":"细分领域名","detail":"该领域主要环节/产品"}]}`,
    });
    const parsed = parseJsonLoose<{ branches?: Branch[] }>(raw);
    const list = (parsed?.branches ?? []).filter(
      (b) => b && typeof b.name === "string" && ["上游", "中游", "下游"].includes(b.tier),
    );
    if (list.length) return list.map((b) => ({ tier: b.tier, name: b.name, detail: String(b.detail ?? "") }));
  } catch {
    /* 落到兜底 */
  }
  return DC_BRANCHES;
}

export const industryChainTask: ResearchTask = {
  id: "industry-chain",
  label: "产业链全景尽调",
  validateInput(input: unknown): InputCheck {
    const o = (input ?? {}) as Record<string, unknown>;
    const industry = typeof o.industry === "string" ? o.industry.trim() : "";
    if (!industry || industry.length > 80) return { ok: false, error: "industry 必填且不超过 80 字（如：数据中心）" };
    const regions = typeof o.regions === "string" && o.regions.trim() ? o.regions.trim() : DEFAULT_REGIONS;
    return { ok: true, value: { industry, regions } };
  },
  async plan(input, deps): Promise<ResearchPlan> {
    const industry = String(input.industry);
    const regions = String(input.regions ?? DEFAULT_REGIONS);
    const branches = isDataCenter(industry) ? DC_BRANCHES : await decompose(industry, deps);
    const units: SectionPlan[] = [
      {
        idx: 1,
        title: "产业链全景概述",
        brief: `概述「${industry}」产业链的上中下游结构与整体逻辑，列出各环节关键细分领域，说明产业链价值分配与当前所处周期。研究区域：${regions}。`,
        queries: [`${industry} 产业链 上下游 全景`, `${industry} 产业链 价值分配 龙头`],
      },
      ...branches.map((b, i) => branchUnit(i + 2, industry, b, regions)),
    ];
    return {
      units,
      report: {
        title: `${industry} · 产业链全景尽调`,
        subtitle: `上中下游 ${branches.length} 个细分领域 × 15 维度`,
        notices: ["对每个细分领域按 15 维标准框架研究；标注「待核实/低置信/数据冲突」处请人工复核后用于投资决策。"],
      },
    };
  },
};
```

- [ ] **Step 4: 注册** — `src/tasks/registry.ts` 加 import 与表项：

```ts
import { industryChainTask } from "./industry-chain";
// …在 TASKS 中加：
  [industryChainTask.id]: industryChainTask,
```

- [ ] **Step 5: 验证** — `npm test -- industry-chain` 全过 + `npm test`（全量保持绿）+ `npm run build`（tsc 干净）

- [ ] **Step 6: Commit**

```bash
git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI add research-backend/src/tasks/industry-chain.ts research-backend/src/tasks/registry.ts research-backend/tests/industry-chain.test.ts
git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI commit -m "feat(backend): industry-chain research task (DC 15-dim panorama per PPTX)"
```

---

### Task 2: portal 任务配置 + 首页卡片

**Files:**
- Modify: `portal-v2/lib/research-tasks.ts`（加 industry-chain TaskConfig，放在对象首位）
- Modify: `portal-v2/app/page.tsx`（研究卡区加一张 industry-chain 卡）

- [ ] **Step 1: lib/research-tasks.ts 在 `RESEARCH_TASKS` 对象开头加**

```ts
  "industry-chain": {
    id: "industry-chain",
    title: "产业链全景尽调",
    kicker: "产业链尽调",
    intro: "输入行业（如数据中心），研究 Agent 拆解上中下游细分领域，对每个细分领域按 15 维标准框架（分区域市场规模/增速/政策/技术/壁垒/竞争/供需/机会/风险/跟踪指标）联网研究并交叉校验，输出产业链全景报告。注：细分领域多、单次约需数分钟。",
    fields: [
      { name: "industry", label: "行业名 *", placeholder: "数据中心", type: "text", required: true },
      { name: "regions", label: "研究区域（选填，默认 7 区）", placeholder: "中国、北美、东南亚", type: "text" },
    ],
    buildInput: (f) => ({ industry: f.industry, regions: f.regions || undefined }),
  },
```

- [ ] **Step 2: app/page.tsx 在研究卡区追加一张卡**（与现有 3 张研究卡同结构；放在研究卡组首位）。先读现有研究卡块（grep `research/ma-scan` 或 `ResearchCard`/研究卡片定义）找到插入点与组件，照搬其 JSX，文案改为：

```tsx
  { href: "/research/industry-chain", title: "产业链全景尽调", desc: "输入行业→拆解上中下游细分领域→每个领域按 15 维标准框架联网研究+交叉校验→产业链全景报告。", pills: ["上中下游拆解", "15 维框架", "多区域市场", "交叉校验"] },
```

（若首页研究卡是数组驱动，则加入该数组项即可；若是逐张手写 JSX，则照搬一张改文案与 href。实现者按现有写法适配。）

- [ ] **Step 3: 验证构建** — `cd portal-v2 && npx vitest run`（既有测试保持绿）+ `APP_PASSWORD=x AUTH_SECRET=y npm run build`（编译通过，路由含 `/research/[taskType]` 已存在，无需新路由）

- [ ] **Step 4: Commit**

```bash
git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI add portal-v2/lib/research-tasks.ts portal-v2/app/page.tsx
git -C /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI commit -m "feat(portal): industry-chain task config + home card"
```

---

### Task 3: mock 全链路冒烟（本地）

- [ ] **Step 1: 起 mock 后端，发一单 industry-chain（数据中心），确认 11 units 全跑到 done 出报告**

```bash
cd /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI/research-backend
BACKEND_API_KEY=dev PRIMARY_PROVIDER=mock VERIFIER_PROVIDER=mock SEARCH_PROVIDER=mock DB_PATH=:memory: npx tsx src/index.ts > /tmp/ic-smoke.log 2>&1 &
SRV=$!; sleep 3
JID=$(curl -s -X POST localhost:8990/jobs -H 'Authorization: Bearer dev' -H 'Content-Type: application/json' -d '{"taskType":"industry-chain","input":{"industry":"数据中心"}}' | python3 -c "import sys,json;print(json.load(sys.stdin)['jobId'])")
sleep 6
curl -s localhost:8990/jobs/$JID -H 'Authorization: Bearer dev' | python3 -c "import sys,json;j=json.load(sys.stdin);print('status',j['status'],'progress',j['progress'])"
curl -s localhost:8990/jobs/$JID/report -H 'Authorization: Bearer dev' | grep -oE "<title>[^<]*</title>|【上游】|【中游】|【下游】" | sort -u | head
kill $SRV 2>/dev/null
```
Expected: status done, progress 11, 报告含【上游】【中游】【下游】标题与「数据中心 · 产业链全景尽调」。

---

### Task 4: 上线（后端+隧道重连 + EdgeOne 重部署 + 公网真实冒烟）

> 部署形态同 Phase 1/2：EdgeOne portal（公网）+ 本机 research-backend（DeepSeek 主 + Qwen 校验 + Tavily 搜索）经 cloudflared 隧道。隧道 URL 临时，需重连后更新 EdgeOne env。

- [ ] **Step 1: 起真实后端**（`research-backend/.env` 已含三 provider key）

```bash
cd /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI/research-backend
set -a; . ./.env; set +a
nohup npx tsx src/index.ts > /tmp/rf-backend.log 2>&1 &
sleep 4; curl -s localhost:8990/health
```

- [ ] **Step 2: 起隧道，拿公网 URL**

```bash
nohup cloudflared tunnel --url http://localhost:8990 > /tmp/rf-tunnel.log 2>&1 &
sleep 12; TURL=$(grep -oE "https://[a-z0-9-]+\.trycloudflare\.com" /tmp/rf-tunnel.log | head -1); echo "$TURL" > /tmp/rf_tunnel_url.txt; echo "$TURL"
curl -s -o /dev/null -w "tunnel health %{http_code}\n" "$TURL/health"
```

- [ ] **Step 3: 更新 EdgeOne env（隧道变了就要更新）+ 重部署**

```bash
cd /Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI/portal-v2
edgeone pages env set RESEARCH_BACKEND_URL "$(cat /tmp/rf_tunnel_url.txt)"
edgeone pages env set BACKEND_API_KEY "$(grep BACKEND_API_KEY ../research-backend/.env | cut -d= -f2)"
edgeone pages deploy -n re-fund-ai -e production -a global
```

- [ ] **Step 4: 公网真实冒烟** — 登录 → 首页见「产业链全景尽调」卡 → 发一单「数据中心」→ 轮询到 done → 报告含上中下游 10 细分领域 + 15 维内容 + 真实来源。（11 units 真实研究约 8-12 分钟，耐心轮询。）

- [ ] **Step 5: 收尾** — 更新 `docs/PHASE2_RESEARCH_PLAN.md` 或新增 `docs/PHASE3_DC_PLAN.md` 记录；OSStack 卡全部 done；`git push origin main`。

---

## Self-Review
- 覆盖 PPTX Slide 1：产业链上中下游拆解（内置 DC 结构保真）+ 15 维调研提示词（DIMENSIONS_15 逐字）+ 多区域（默认 7 区）+ 全景报告。✅
- 复用：run.ts/report.ts/队列/provider 零改动；portal 通用页零改动。✅
- 无占位符；类型 `Branch`/`SectionPlan`/`ResearchPlan` 一致。✅
- Slide 2（建模/PPT/Dashboard）明确不在本计划，留后续。
