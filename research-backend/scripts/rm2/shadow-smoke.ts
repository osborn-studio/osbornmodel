// RM-2 Task 5（plan §9 Step 3，sha 027f2125）：shadow 冒烟套件。
//
// 用途：对任意 research-backend 起源（本地 fixture、未来的 Render shadow）跑一整套
// 只读为主的 journeys，并产出单个 JSON 报告（时间戳/状态码/延迟/相关 ID/输出摘要），
// 任一失败 → 非零退出。报告与日志**绝不**包含 bearer、响应正文或任何 payload。
//
// 安全边界（Gates B1/B2 关闭状态下即可合并）：
//   - ORIGIN / SHADOW_BEARER 只从环境读取，永不打印；
//   - ORIGIN 含 "trycloudflare"（任意大小写，raw 串或规范化后的 host）→ 未发任何
//     网络请求即拒绝（quick tunnel 是 RM-2 明令退役的形态，见 ADR-RM-001）；
//   - --skip-jobs：跳过会产生 LLM 消费的 diligence job journey（CI 默认无消费）；
//   - --wait-restart：把重启行为表达为操作者触发的检查——脚本观察 /ready 先离线
//     （503 或连接失败）再回到 200 ready:true，两个阶段都有界超时。
//
// 用法：
//   ORIGIN=… SHADOW_BEARER=… npx tsx scripts/rm2/shadow-smoke.ts [--skip-jobs] [--wait-restart] [--out report.json]
// 退出码：0 全绿；1 任一检查失败；2 配置/守门拒绝。
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";

// ---------------------------------------------------------------------------
// Golden fixture —— 逐字复制自 tests/dcf-engine.test.ts 的 BASE（该文件是本仓
// DCF 财务 golden 的唯一权威）。不发明新 golden；漂移由 rm2-shadow-smoke.test.ts
// 的深度相等断言钉死。
// ---------------------------------------------------------------------------
export const GOLDEN_DCF_ASSUMPTIONS = {
  revenueLines: [
    { name: "主营", baseRevenue: 100, cagr: 0.1 },
    { name: "次要", baseRevenue: 50, cagr: 0.05 },
  ],
  grossMarginPct: 0.6,
  sgaPct: 0.2,
  rdPct: 0.05,
  sbcPct: 0.03,
  daPct: 0.04,
  capexPct: 0.05,
  wcPctOfRev: 0.1,
  taxRate: 0.25,
  wacc: 0.1,
  terminalG: 0.03,
  forecastYears: 8,
  sharesDiluted: 100,
  netDebt: 200,
  exitEvEbitda: 12,
  currency: "CNY",
  currencyUnit: "亿",
} as const;

const EPS = 1e-6;
const close = (a: number, b: number) => Math.abs(a - b) <= EPS * Math.max(1, Math.abs(a), Math.abs(b));

interface ForecastRowShape {
  revenue: number;
  fcff: number;
  fcfExSbc: number;
  fcffAdj?: number;
}

interface VariantShape {
  ev: number;
  equity: number;
  perShare: number;
  pvExplicit: number;
  pvTerminal: number;
  terminalPctEv: number;
}

/**
 * 校验 /dcf/recompute 输出的财务 golden 不变量。返回不匹配描述列表（空 = 通过）。
 * 全部期望值来自 tests/dcf-engine.test.ts 对同一 BASE fixture 的既有断言：
 *   ev = pvExplicit + pvTerminal；equity = ev − netDebt；perShare = equity / shares；
 *   forecast[0].revenue = 150；forecast[1].revenue = 100·1.1 + 50·1.05；
 *   exSbc < fcff（逐年与每股）；terminalPctEv ∈ (0,1)；min ≤ median ≤ max；
 *   敏感性中心格 = fcff.perShare（rows 中心 = wacc，cols 中心 = terminalG）。
 */
export function checkDcfGolden(body: unknown): string[] {
  const bad: string[] = [];
  const b = body as {
    valuation?: Record<string, VariantShape> & { rangePerShare?: { min: number; median: number; max: number } };
    forecast?: ForecastRowShape[];
    sensitivity?: { rows: number[]; cols: number[]; grid: number[][] };
  };
  const v = b?.valuation;
  const f = b?.forecast;
  const s = b?.sensitivity;
  if (!v || !f || !s) return ["响应缺少 valuation/forecast/sensitivity 结构"];

  if (f.length !== GOLDEN_DCF_ASSUMPTIONS.forecastYears) bad.push(`forecast 年数 ${f.length} ≠ ${GOLDEN_DCF_ASSUMPTIONS.forecastYears}`);
  if (!close(f[0]?.revenue, 150)) bad.push(`forecast[0].revenue ≠ 150`);
  if (!close(f[1]?.revenue, 100 * 1.1 + 50 * 1.05)) bad.push(`forecast[1].revenue ≠ 162.5`);

  for (const key of ["fcff", "ebitda", "adjusted", "exSbc"] as const) {
    const x = v[key];
    if (!x) { bad.push(`缺少变体 ${key}`); continue; }
    if (!close(x.ev, x.pvExplicit + x.pvTerminal)) bad.push(`${key}: ev ≠ pvExplicit + pvTerminal`);
    if (!close(x.equity, x.ev - GOLDEN_DCF_ASSUMPTIONS.netDebt)) bad.push(`${key}: equity ≠ ev − netDebt`);
    if (!close(x.perShare, x.equity / GOLDEN_DCF_ASSUMPTIONS.sharesDiluted)) bad.push(`${key}: perShare ≠ equity / shares`);
    if (!(x.terminalPctEv > 0 && x.terminalPctEv < 1)) bad.push(`${key}: terminalPctEv ∉ (0,1)`);
    if (!Number.isFinite(x.perShare)) bad.push(`${key}: perShare 非有限数`);
  }
  for (let i = 0; i < f.length; i++) {
    if (!(f[i].fcfExSbc < f[i].fcff)) bad.push(`forecast[${i}]: fcfExSbc ≥ fcff`);
    // BASE 无 nonRecurring：fcffAdj 必须逐年等于 fcff（tests/dcf-engine.test.ts「fcffAdj 受 nonRecurring 影响」的 r0 半边）
    const adj = f[i].fcffAdj;
    if (typeof adj !== "number" || !close(adj, f[i].fcff)) bad.push(`forecast[${i}]: fcffAdj ≠ fcff（BASE 无 nonRecurring）`);
  }
  if (v.exSbc && v.fcff && !(v.exSbc.perShare < v.fcff.perShare)) bad.push("exSbc.perShare ≥ fcff.perShare");
  const r = v.rangePerShare;
  if (!r || !(r.min <= r.median && r.median <= r.max)) bad.push("rangePerShare 非 min ≤ median ≤ max");
  const cr = Math.floor(s.rows.length / 2);
  const cc = Math.floor(s.cols.length / 2);
  if (!close(s.rows[cr], GOLDEN_DCF_ASSUMPTIONS.wacc)) bad.push("敏感性 rows 中心 ≠ wacc");
  if (!close(s.cols[cc], GOLDEN_DCF_ASSUMPTIONS.terminalG)) bad.push("敏感性 cols 中心 ≠ terminalG");
  if (v.fcff && !close(s.grid[cr]?.[cc], v.fcff.perShare)) bad.push("敏感性中心格 ≠ fcff.perShare");
  return bad;
}

// ---------------------------------------------------------------------------
// Origin 守门
// ---------------------------------------------------------------------------
export function assertOriginAllowed(origin: string): URL {
  if (!origin) throw new Error("ORIGIN 必填（如 https://<service>.onrender.com）");
  let u: URL;
  try {
    u = new URL(origin);
  } catch {
    throw new Error("ORIGIN 不是合法 URL");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    throw new Error(`ORIGIN 协议 ${u.protocol} 不允许（仅 http/https）`);
  }
  // raw 串 + URL 规范化后的 href/hostname 一起查，堵大小写/编码绕过。
  const hay = `${origin}\n${u.href}\n${u.hostname}`.toLowerCase();
  if (hay.includes("trycloudflare")) {
    throw new Error(
      "ORIGIN 指向 trycloudflare quick tunnel —— 拒绝执行。RM-2 的 shadow 必须跑在 ADR-RM-001 批准的稳定起源上。",
    );
  }
  return u;
}

// ---------------------------------------------------------------------------
// 报告模型
// ---------------------------------------------------------------------------
export interface SmokeCheck {
  id: string;
  name: string;
  ok: boolean;
  skipped?: boolean;
  statusCode?: number;
  latencyMs?: number;
  correlationId?: string;
  /** 输出摘要（sha256 hex）。只记摘要，绝不记正文。 */
  digestSha256?: string;
  bytes?: number;
  detail?: string;
}

export interface SmokeReport {
  version: 1;
  tool: "rm2-shadow-smoke";
  planSha: "027f2125";
  startedAt: string;
  finishedAt: string;
  originHost: string;
  skipJobs: boolean;
  waitRestart: boolean;
  ok: boolean;
  failures: string[];
  checks: SmokeCheck[];
}

export interface SmokeOptions {
  origin: string;
  bearer: string;
  skipJobs?: boolean;
  waitRestart?: boolean;
  /** diligence job 轮询的有界超时（默认 15 分钟）。 */
  jobTimeoutMs?: number;
  jobPollIntervalMs?: number;
  restartNotReadyTimeoutMs?: number;
  restartReadyTimeoutMs?: number;
  restartPollIntervalMs?: number;
  requestTimeoutMs?: number;
  fetchImpl?: typeof fetch;
  /** 进度日志（默认 stderr）。永不输出 bearer / 正文。 */
  log?: (line: string) => void;
}

const CORRELATION_HEADERS = ["x-request-id", "x-correlation-id", "rndr-id", "cf-ray", "fly-request-id"];

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

// ---------------------------------------------------------------------------
// --wait-restart：/ready 必须先离线（503 或连接失败）再回到 200 ready:true。
// ---------------------------------------------------------------------------
export async function waitForReadyFlip(
  origin: string,
  opts: {
    fetchImpl?: typeof fetch;
    pollIntervalMs?: number;
    notReadyTimeoutMs?: number;
    readyTimeoutMs?: number;
  } = {},
): Promise<{ ok: boolean; detail: string }> {
  const f = opts.fetchImpl ?? fetch;
  const interval = opts.pollIntervalMs ?? 2_000;
  const notReadyDeadline = Date.now() + (opts.notReadyTimeoutMs ?? 5 * 60_000);
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  const probe = async (): Promise<"ready" | "down"> => {
    try {
      // redirect:"manual"：与主套件同规——绝不跟随重定向（防被 302 引到未批准起源）
      const res = await f(`${origin}/ready`, { signal: AbortSignal.timeout(5_000), redirect: "manual" });
      if (res.status === 200) {
        const j = (await res.json().catch(() => null)) as { ready?: boolean } | null;
        return j?.ready === true ? "ready" : "down";
      }
      return "down";
    } catch {
      return "down"; // 重启窗口内连接失败等同 503
    }
  };

  // 阶段 1：等待离线（操作者此刻触发重启）
  let sawDown = false;
  while (Date.now() < notReadyDeadline) {
    if ((await probe()) === "down") {
      sawDown = true;
      break;
    }
    await sleep(interval);
  }
  if (!sawDown) return { ok: false, detail: "有界超时内未观察到 /ready 离线（重启未发生？）" };

  // 阶段 2：等待回到 ready
  const readyDeadline = Date.now() + (opts.readyTimeoutMs ?? 5 * 60_000);
  while (Date.now() < readyDeadline) {
    if ((await probe()) === "ready") return { ok: true, detail: "观察到 /ready 503→200 翻转" };
    await sleep(interval);
  }
  return { ok: false, detail: "观察到离线但有界超时内未恢复 ready:true" };
}

// ---------------------------------------------------------------------------
// 主套件
// ---------------------------------------------------------------------------
export async function runShadowSmoke(opts: SmokeOptions): Promise<SmokeReport> {
  const u = assertOriginAllowed(opts.origin);
  if (!opts.bearer) throw new Error("SHADOW_BEARER 必填（永不打印）");
  const origin = opts.origin.replace(/\/+$/, "");
  const f = opts.fetchImpl ?? fetch;
  const log = opts.log ?? ((line: string) => process.stderr.write(`${line}\n`));
  const reqTimeout = opts.requestTimeoutMs ?? 30_000;
  const auth = { Authorization: `Bearer ${opts.bearer}` };
  const json = { "Content-Type": "application/json" };
  const checks: SmokeCheck[] = [];
  const startedAt = new Date().toISOString();

  interface Hit {
    status: number;
    latencyMs: number;
    correlationId?: string;
    body: string;
    contentType: string;
    error?: string;
  }
  const hit = async (path: string, init: RequestInit = {}): Promise<Hit> => {
    const t0 = performance.now();
    try {
      // redirect:"manual"（codex P1）：绝不跟随重定向 —— 被批准的起源不得把冒烟
      // 流量 302 到任何别处（含 trycloudflare 二跳）；3xx 一律按检查失败处理。
      const res = await f(`${origin}${path}`, { ...init, signal: AbortSignal.timeout(reqTimeout), redirect: "manual" });
      const body = await res.text();
      const latencyMs = Math.round(performance.now() - t0);
      let correlationId: string | undefined;
      for (const h of CORRELATION_HEADERS) {
        const val = res.headers.get(h);
        // 响应头是服务端可控输入：截断，且绝不允许携带 bearer（防反射泄漏）
        if (val && !val.includes(opts.bearer)) { correlationId = `${h}=${val.slice(0, 120)}`; break; }
      }
      return { status: res.status, latencyMs, correlationId, body, contentType: res.headers.get("content-type") ?? "" };
    } catch (e) {
      return {
        status: 0,
        latencyMs: Math.round(performance.now() - t0),
        body: "",
        contentType: "",
        error: e instanceof Error ? e.message : String(e),
      };
    }
  };
  const parse = (body: string): unknown => { try { return JSON.parse(body); } catch { return null; } };
  const record = (c: SmokeCheck) => {
    if (c.detail) c.detail = c.detail.slice(0, 300); // 防御纵深：detail 一律截断
    checks.push(c);
    log(`[shadow-smoke] ${c.ok ? "PASS" : c.skipped ? "SKIP" : "FAIL"} ${c.id}${c.detail ? ` — ${c.detail}` : ""}`);
  };

  // 1. /health
  {
    const h = await hit("/health");
    const j = parse(h.body) as { ok?: boolean } | null;
    record({
      id: "health", name: "GET /health 200 ok:true",
      ok: h.status === 200 && j?.ok === true,
      statusCode: h.status, latencyMs: h.latencyMs, correlationId: h.correlationId,
      detail: h.error ?? (h.status === 200 ? undefined : `status=${h.status}`),
    });
  }

  // 2. /ready —— 200 ready:true 且 bridgeExpired 字段（boolean）必须在场（ADR-RM-003 关键字监控依赖它）
  {
    const h = await hit("/ready");
    const j = parse(h.body) as { ready?: boolean; bridgeExpired?: boolean } | null;
    const ok = h.status === 200 && j?.ready === true && typeof j?.bridgeExpired === "boolean";
    // 响应载荷可控（codex P1）：非 boolean 值绝不插值进 detail/日志，只标 INVALID。
    const bridgeDetail = typeof j?.bridgeExpired === "boolean" ? String(j.bridgeExpired) : "MISSING/INVALID";
    record({
      id: "ready", name: "GET /ready 200 ready:true + bridgeExpired 字段在场",
      ok, statusCode: h.status, latencyMs: h.latencyMs, correlationId: h.correlationId,
      detail: h.error ?? `bridgeExpired=${bridgeDetail}`,
    });
  }

  // 3. 未鉴权受保护路由一律 401（与 tests/api.test.ts 的 fail-closed 合约同列表）
  {
    const routes: Array<[string, string]> = [
      ["GET", "/jobs"], ["POST", "/jobs"],
      ["GET", "/jobs/rm2-shadow-smoke-nonexistent"], ["GET", "/jobs/rm2-shadow-smoke-nonexistent/report"],
      ["POST", "/pitch"], ["POST", "/dcf"], ["POST", "/dcf/recompute"],
      ["POST", "/search"], ["POST", "/fresh-data"],
    ];
    const bad: string[] = [];
    let worst = 401;
    for (const [method, path] of routes) {
      const h = await hit(path, { method });
      if (h.status !== 401) { bad.push(`${method} ${path}→${h.status}`); worst = h.status; }
    }
    // 错误 bearer 同样必须 401
    const wrong = await hit("/search", { method: "POST", headers: { Authorization: "Bearer rm2-shadow-smoke-wrong-token", ...json }, body: "{}" });
    if (wrong.status !== 401) bad.push(`POST /search(wrong bearer)→${wrong.status}`);
    record({
      id: "auth-401", name: "未鉴权/错误 bearer 的受保护路由一律 401",
      ok: bad.length === 0, statusCode: bad.length === 0 ? 401 : worst,
      detail: bad.length ? `失守：${bad.join("; ")}` : undefined,
    });
  }

  // 4. 鉴权搜索（空结果可容忍）
  {
    const h = await hit("/search", { method: "POST", headers: { ...auth, ...json }, body: JSON.stringify({ query: "osbornmodel rm2 shadow smoke probe" }) });
    const j = parse(h.body) as { results?: unknown } | null;
    record({
      id: "search", name: "POST /search 200 + results 数组（空可容忍）",
      ok: h.status === 200 && Array.isArray(j?.results),
      statusCode: h.status, latencyMs: h.latencyMs, correlationId: h.correlationId,
      digestSha256: sha256(h.body), bytes: h.body.length,
      detail: h.error ?? (h.status === 200 ? `results=${Array.isArray(j?.results) ? (j?.results as unknown[]).length : "非数组"}` : `status=${h.status}`),
    });
  }

  // 5. typed provider-failure 分类：provider 故障/未配置必须表现为 typed 响应，绝不 5xx 崩溃
  {
    const h = await hit("/search", { method: "POST", headers: { ...auth, ...json }, body: JSON.stringify({ query: "provider failure classification probe", intent: "authoritative" }) });
    const j = parse(h.body) as { results?: unknown } | null;
    const typed = h.status === 200 && Array.isArray(j?.results);
    record({
      id: "provider-failure-typed", name: "provider 故障→typed 分类（200+空数组），非 500 崩溃",
      ok: typed, statusCode: h.status, latencyMs: h.latencyMs, correlationId: h.correlationId,
      detail: h.error ?? (typed ? undefined : `status=${h.status}（provider 错误穿透为非 typed 响应）`),
    });
  }

  // 6. /fresh-data typed
  {
    const h = await hit("/fresh-data", { method: "POST", headers: { ...auth, ...json }, body: JSON.stringify({ entity: "rm2 shadow smoke probe", fields: ["最新营收"] }) });
    const j = parse(h.body) as { facts?: unknown } | null;
    record({
      id: "fresh-data", name: "POST /fresh-data 200 + facts 数组（空可容忍）",
      ok: h.status === 200 && Array.isArray(j?.facts),
      statusCode: h.status, latencyMs: h.latencyMs, correlationId: h.correlationId,
      digestSha256: sha256(h.body), bytes: h.body.length,
      detail: h.error,
    });
  }

  // 7. /pitch —— 200（deck 结构）或 503（typed 未配置），其余一律红
  {
    const h = await hit("/pitch", { method: "POST", headers: { ...auth, ...json }, body: JSON.stringify({ material: "rm2 shadow smoke 合成项目资料：新能源示例（探针，无商业含义）" }) });
    const j = parse(h.body) as { title?: unknown; slides?: unknown; error?: unknown } | null;
    const ok =
      (h.status === 200 && typeof j?.title === "string" && Array.isArray(j?.slides)) ||
      (h.status === 503 && typeof j?.error === "string");
    record({
      id: "pitch", name: "POST /pitch 200(deck) 或 503(typed)",
      ok, statusCode: h.status, latencyMs: h.latencyMs, correlationId: h.correlationId,
      digestSha256: sha256(h.body), bytes: h.body.length,
      detail: h.error ?? `status=${h.status}`,
    });
  }

  // 8. /dcf 生成 —— 200（§A 结构）或 503（typed 未配置）
  {
    const h = await hit("/dcf", { method: "POST", headers: { ...auth, ...json }, body: JSON.stringify({ company: "贵州茅台" }) });
    const j = parse(h.body) as { valuation?: { fcff?: { perShare?: unknown } }; error?: unknown } | null;
    const ok =
      (h.status === 200 && typeof j?.valuation?.fcff?.perShare === "number") ||
      (h.status === 503 && typeof j?.error === "string");
    record({
      id: "dcf-generate", name: "POST /dcf 200(§A JSON) 或 503(typed)",
      ok, statusCode: h.status, latencyMs: h.latencyMs, correlationId: h.correlationId,
      digestSha256: sha256(h.body), bytes: h.body.length,
      detail: h.error ?? `status=${h.status}`,
    });
  }

  // 9. /dcf/recompute golden —— 财务 golden 输出必须不变（tests/dcf-engine.test.ts 的 BASE）
  {
    const h = await hit("/dcf/recompute", { method: "POST", headers: { ...auth, ...json }, body: JSON.stringify({ company: "RM2-GOLDEN", assumptions: GOLDEN_DCF_ASSUMPTIONS }) });
    const mismatches = h.status === 200 ? checkDcfGolden(parse(h.body)) : [`status=${h.status}`];
    record({
      id: "dcf-golden", name: "POST /dcf/recompute 财务 golden 不变（BASE fixture）",
      ok: h.status === 200 && mismatches.length === 0,
      statusCode: h.status, latencyMs: h.latencyMs, correlationId: h.correlationId,
      digestSha256: sha256(h.body), bytes: h.body.length,
      detail: h.error ?? (mismatches.length ? `golden 不匹配：${mismatches.slice(0, 5).join("; ")}` : undefined),
    });
  }

  // 10. diligence job journey（create → poll → report）—— 唯一会产生 LLM 消费的 journey
  let createdJobId: string | undefined;
  if (opts.skipJobs) {
    record({ id: "jobs-journey", name: "diligence job create→poll→report", ok: true, skipped: true, detail: "--skip-jobs（无消费模式）" });
  } else {
    const create = await hit("/jobs", {
      method: "POST", headers: { ...auth, ...json },
      body: JSON.stringify({ taskType: "diligence", input: { company: "RM2 Shadow Smoke 合成样本公司", notes: "shadow-smoke 合成探针任务，可随时删除" } }),
    });
    const cj = parse(create.body) as { jobId?: string } | null;
    if (create.status !== 201 || typeof cj?.jobId !== "string") {
      record({ id: "jobs-journey", name: "diligence job create→poll→report", ok: false, statusCode: create.status, latencyMs: create.latencyMs, correlationId: create.correlationId, detail: create.error ?? `create status=${create.status}` });
    } else {
      createdJobId = cj.jobId;
      const deadline = Date.now() + (opts.jobTimeoutMs ?? 15 * 60_000);
      const interval = opts.jobPollIntervalMs ?? 3_000;
      // 响应载荷可控（codex P1）：status 只接受闭枚举，未知值一律记 "unknown"，
      // 防止服务端把任意字符串（乃至反射的凭据）注入 detail/日志。
      const KNOWN_STATUS = new Set(["queued", "running", "done", "failed"]);
      let status = "queued";
      let lastHit: Hit | undefined;
      while (Date.now() < deadline) {
        lastHit = await hit(`/jobs/${createdJobId}`, { headers: auth });
        const pj = parse(lastHit.body) as { status?: string } | null;
        status = typeof pj?.status === "string" && KNOWN_STATUS.has(pj.status) ? pj.status : "unknown";
        if (status === "done" || status === "failed") break;
        await new Promise((r) => setTimeout(r, interval));
      }
      if (status !== "done") {
        record({ id: "jobs-journey", name: "diligence job create→poll→report", ok: false, statusCode: lastHit?.status, detail: `job 终态=${status}（有界超时或失败）` });
      } else {
        const rep = await hit(`/jobs/${createdJobId}/report`, { headers: auth });
        // Content-Type 是服务端可控头（codex P1 round 2）：detail 只记闭枚举分类，绝不原样插值。
        const ctClass = rep.contentType.includes("text/html") ? "text/html" : "unexpected";
        record({
          id: "jobs-journey", name: "diligence job create→poll→report",
          ok: rep.status === 200 && rep.contentType.includes("text/html"),
          statusCode: rep.status, latencyMs: rep.latencyMs, correlationId: rep.correlationId,
          digestSha256: sha256(rep.body), bytes: rep.body.length,
          detail: rep.error ?? `report content-type=${ctClass}`,
        });
      }
    }
  }

  // 11. 历史/列表路由
  {
    const list = await hit("/jobs", { headers: auth });
    const lj = parse(list.body) as { jobs?: unknown } | null;
    const filtered = await hit("/jobs?taskType=diligence", { headers: auth });
    const fj = parse(filtered.body) as { jobs?: unknown } | null;
    const missing = await hit("/jobs/rm2-shadow-smoke-nonexistent", { headers: auth });
    const mj = parse(missing.body) as { error?: unknown } | null;
    const ok =
      list.status === 200 && Array.isArray(lj?.jobs) &&
      filtered.status === 200 && Array.isArray(fj?.jobs) &&
      missing.status === 404 && typeof mj?.error === "string";
    record({
      id: "history", name: "GET /jobs 列表 + taskType 过滤 + 404 typed",
      ok, statusCode: list.status, latencyMs: list.latencyMs, correlationId: list.correlationId,
      digestSha256: sha256(list.body), bytes: list.body.length,
      detail: ok ? `jobs=${(lj?.jobs as unknown[]).length}` : `list=${list.status} filtered=${filtered.status} missing=${missing.status}`,
    });
  }

  // 12. 重启行为（操作者触发）：--wait-restart 才执行，两阶段有界超时
  if (opts.waitRestart) {
    log("[shadow-smoke] --wait-restart：现在请操作者触发一次受控重启（平台 restart / docker restart）……");
    const flip = await waitForReadyFlip(origin, {
      fetchImpl: f,
      pollIntervalMs: opts.restartPollIntervalMs,
      notReadyTimeoutMs: opts.restartNotReadyTimeoutMs,
      readyTimeoutMs: opts.restartReadyTimeoutMs,
    });
    record({ id: "restart", name: "/ready 503→200 跨重启翻转（操作者触发）", ok: flip.ok, detail: flip.detail });
  } else {
    record({ id: "restart", name: "/ready 503→200 跨重启翻转（操作者触发）", ok: true, skipped: true, detail: "未传 --wait-restart" });
  }

  const failures = checks.filter((c) => !c.ok && !c.skipped).map((c) => c.id);
  const report: SmokeReport = {
    version: 1,
    tool: "rm2-shadow-smoke",
    planSha: "027f2125",
    startedAt,
    finishedAt: new Date().toISOString(),
    originHost: u.hostname,
    skipJobs: opts.skipJobs ?? false,
    waitRestart: opts.waitRestart ?? false,
    ok: failures.length === 0,
    failures,
    checks,
  };

  // 泄漏红线（防御纵深）：报告序列化后绝不允许含 bearer —— 命中即 fail-closed。
  if (JSON.stringify(report).includes(opts.bearer)) {
    throw new Error("内部错误：报告包含 bearer —— 拒绝输出（fail-closed）");
  }
  return report;
}

// ---------------------------------------------------------------------------
// CLI 入口
// ---------------------------------------------------------------------------
const isCli = process.argv[1]?.endsWith("shadow-smoke.ts");
if (isCli) {
  const argv = process.argv.slice(2);
  const flag = (name: string) => argv.includes(name);
  const arg = (name: string): string | undefined => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const numArg = (name: string): number | undefined => {
    const v = arg(name);
    return v === undefined ? undefined : Number(v);
  };
  (async () => {
    let report: SmokeReport;
    try {
      report = await runShadowSmoke({
        origin: process.env.ORIGIN ?? "",
        bearer: process.env.SHADOW_BEARER ?? "",
        skipJobs: flag("--skip-jobs"),
        waitRestart: flag("--wait-restart"),
        jobTimeoutMs: numArg("--job-timeout-ms"),
        restartNotReadyTimeoutMs: numArg("--restart-timeout-ms"),
        restartReadyTimeoutMs: numArg("--restart-timeout-ms"),
      });
    } catch (e) {
      console.error(`[shadow-smoke] 拒绝执行：${e instanceof Error ? e.message : e}`);
      process.exit(2);
    }
    const out = arg("--out");
    const serialized = `${JSON.stringify(report, null, 2)}\n`;
    if (out) writeFileSync(out, serialized);
    process.stdout.write(serialized);
    console.error(`[shadow-smoke] ${report.ok ? "PASS" : "FAIL"} — ${report.checks.filter((c) => c.ok && !c.skipped).length} pass / ${report.failures.length} fail / ${report.checks.filter((c) => c.skipped).length} skip`);
    process.exit(report.ok ? 0 : 1);
  })();
}
