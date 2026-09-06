// Explicit operator-run functional proof. Uses pre-provisioned synthetic users;
// never creates members or sends mail. Credentials and report bodies stay private.
import fs from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { createServerClient } from "@supabase/ssr";
import { request as playwrightRequest } from "@playwright/test";

const accountsFile = process.env.CLOUD_PROBE_ACCOUNTS_FILE;
if (!accountsFile) throw new Error("CLOUD_PROBE_ACCOUNTS_FILE must name private synthetic-account credentials");
const accounts = JSON.parse(fs.readFileSync(accountsFile, "utf8"));
if (!accounts.every(a => a.email.endsWith("@example.invalid"))) throw new Error("Only synthetic accounts are permitted");
const origin = process.env.CLOUD_PROBE_ORIGIN || "https://osbornmodel.com";
const output = process.env.CLOUD_PROBE_OUTPUT;
const evidence = process.argv.includes("--resume-research") && output
  ? JSON.parse(fs.readFileSync(output, "utf8"))
  : { observedAt: new Date().toISOString(), origin, checks: [], jobs: [] };
const flush = () => { if (output) fs.writeFileSync(output, JSON.stringify(evidence, null, 2)); };

async function session(account) {
  let jar = [];
  const auth = createServerClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, {
    cookies: { getAll: () => jar, setAll: list => { jar = list; } },
  });
  const { error } = await auth.auth.signInWithPassword(account);
  if (error) throw new Error(`Synthetic sign-in failed (${error.code})`);
  return playwrightRequest.newContext({ baseURL: origin, extraHTTPHeaders: { Cookie: jar.map(c => `${c.name}=${c.value}`).join("; ") }, timeout: 280_000 });
}

const [a, b] = await Promise.all(accounts.map(session));
async function check(label, path, body, options = {}) {
  const start = Date.now();
  const client = options.client || a;
  let response, data;
  try {
    response = await client.fetch(path, { method: body === undefined ? "GET" : "POST", ...(body === undefined ? {} : { data: body }) });
    data = await response.json().catch(() => null);
    const passed = (options.expected || [200, 201]).includes(response.status()) && (options.validate ? !!options.validate(data) : true);
    const result = { label, path, status: response.status(), passed, ms: Date.now() - start, ...(data?.code ? { code: data.code } : {}) };
    if (data && response.ok()) {
      const serialized = JSON.stringify(data.result ?? data);
      result.bytes = Buffer.byteLength(serialized);
      result.sha256 = createHash("sha256").update(serialized).digest("hex");
    }
    evidence.checks.push(result); console.log(JSON.stringify(result)); flush();
    return { data, passed };
  } catch (error) {
    const result = { label, path, passed: false, error: error.name, ms: Date.now() - start };
    evidence.checks.push(result); console.log(JSON.stringify(result)); flush();
    return { data: null, passed: false };
  }
}

try {
  if (process.argv.includes("--proxy-reads")) {
    for (const type of ["diligence", "ic-memo", "industry-chain", "investor-tracking", "ma-scan", "pe-portfolio"]) {
      await check(type + ":list", type === "diligence" ? "/api/diligence/jobs" : "/api/research/jobs?taskType=" + type);
    }
  }
  if (process.argv.includes("--verify-reports")) {
    const previous = JSON.parse(fs.readFileSync(process.env.CLOUD_RESEARCH_EVIDENCE_FILE, "utf8"));
    for (const job of previous.jobs) {
      const path = `${job.path}/${job.jobId}/report`;
      const portal = await a.get(path);
      const portalBody = await portal.text();
      const cloud = await fetch(`https://research-api.osbornmodel.com/jobs/${job.jobId}/report`, {
        headers: { Authorization: `Bearer ${process.env.BACKEND_API_KEY}`, "x-osborn-actor-id": accounts[0].id, "x-osborn-actor-role": "user" },
        signal: AbortSignal.timeout(20_000), redirect: "error", cache: "no-store",
      });
      const cloudBody = await cloud.text();
      const sha256 = createHash("sha256").update(portalBody).digest("hex");
      const saved = previous.checks.find(c => c.label === job.taskType + ":terminal-report");
      const passed = portal.ok() && cloud.ok && sha256 === saved?.sha256 && portalBody === cloudBody;
      const result = { label: job.taskType + ":fixed-cloud-report-match", path, status: portal.status(), cloudStatus: cloud.status, sha256, bytes: Buffer.byteLength(portalBody), passed };
      evidence.checks.push(result); console.log(JSON.stringify(result)); flush();
    }
  }
  if (process.argv.includes("--models")) {
    const ids = process.argv.includes("--buffett-only") ? [] : ["msm", "income-hold", "logistics-dev-core", "dc-idc", "blth-dcf", "valuation-model-core", "cxmt-double-band"];
    for (const id of ids) {
      const meta = await check(`${id}:metadata`, `/api/models/${id}`, undefined, { validate: d => d?.inputs?.length > 0 });
      if (!meta.passed) continue;
      const inputs = Object.fromEntries(meta.data.inputs.map(f => [f.key, f.default]));
      const key = `cloud-proof:${randomUUID()}`;
      const run = await check(`${id}:compute`, `/api/models/${id}/compute`, { inputs, idempotencyKey: key }, { validate: d => d?.runId && d?.result && Object.keys(d.result).length > 0 });
      if (run.data?.runId) {
        await check(`${id}:idempotency`, `/api/models/${id}/compute`, { inputs, idempotencyKey: key }, { validate: d => d?.runId === run.data.runId });
        await check(`${id}:owner-history`, `/api/runs/${run.data.runId}`, undefined, { validate: d => !!d && !d.error });
        await check(`${id}:cross-user-denied`, `/api/runs/${run.data.runId}`, undefined, { client: b, expected: [403, 404] });
        await check(`${id}:versioned-replay`, `/api/runs/${run.data.runId}/replay`, { idempotencyKey: `cloud-replay:${randomUUID()}` }, { validate: d => d?.runId && d?.replayResult === "identical" && d?.diff?.length === 0 });
      }
    }
    const payload = { idempotencyKey: `cloud-proof:${randomUUID()}`, inputSchemaVersion: "1.0.0", subject: { entityId: "SYNTHETIC-0001", entityName: "合成验收公司", valuationDate: "2026-09-05", currency: "CNY", unit: "亿元" }, evidence: [{ id: "synthetic-evidence-1", claim: "合成数据，仅用于系统验收", entityScope: "SYNTHETIC-0001", epistemicStatus: "fact", sourceId: "synthetic-fixture", period: "2026H1", confidence: "high" }], researchObjective: "合成验收", researchScope: "工作流运行路径", knownLimitations: ["非投资材料"] };
    const workflow = await check("buffett:create", "/api/workflows/buffett-system-flow/runs", payload, { validate: d => !!d?.runId });
    if (workflow.passed) {
      const id = workflow.data.runId;
      await check("buffett:idempotency", "/api/workflows/buffett-system-flow/runs", payload, { validate: d => d?.runId === id && d?.deduplicated });
      await check("buffett:owner-history", `/api/workflows/buffett-system-flow/runs/${id}`);
      await check("buffett:cross-user-denied", `/api/workflows/buffett-system-flow/runs/${id}`, undefined, { client: b, expected: [403, 404] });
      const path = `/api/workflows/buffett-system-flow/runs/${id}/transitions`;
      const transition = { idempotencyKey: `cloud-transition:${randomUUID()}`, expectedRevision: 0, action: "COMPLETE_IDENTITY" };
      const revision = n => d => d?.state?.revision === n || d?.revision === n;
      await check("buffett:transition", path, transition, { validate: revision(1) });
      await check("buffett:second-transition", path, { idempotencyKey: `cloud-transition:${randomUUID()}`, expectedRevision: 1, action: "PASS_G2" }, { validate: revision(2) });
      await check("buffett:immutable-replay", path, transition, { validate: d => d?.deduplicated && revision(1)(d) });
      await check("buffett:foreign-transition-denied", path, transition, { client: b, expected: [403, 404] });
      await check("buffett:stale-revision-conflict", path, { ...transition, idempotencyKey: `cloud-conflict:${randomUUID()}` }, { expected: [409] });
    }
    for (const profile of ["cxmt-double-band", "generic-dcf", "nike-china-sotp"]) {
      await check("valuation-workbench:" + profile, "/api/valuation-workbench", { profile, inputs: {} }, { validate: d => d?.result && Object.keys(d.result).length > 0 });
    }
  }
  if (process.argv.includes("--generative")) {
    await check("search:public-source", "/api/search", { query: "Microsoft annual report investor relations" }, { validate: d => d?.results?.length > 0 });
    const samples = Math.min(5, Math.max(1, Number(process.env.CLOUD_GENERATIVE_SAMPLES) || 1));
    for (let sample = 1; sample <= samples; sample++) {
    await check("review-analyzer:synthetic-run", "/api/review-analyzer", { productName: "合成测试水杯", reviews: [{ text: "保温六小时，杯盖方便清洗。", rating: 5 }, { text: "杯盖偶尔漏水，希望改善密封。", rating: 2 }] }, { validate: d => d?.metrics?.totalReviews === 2 && d?.executiveSummary?.length > 0 });
    await check("pitch:synthetic-run", "/api/pitch", { material: "合成测试项目：社区咖啡店，启动资金100万元，月收入20万元，月成本15万元。请生成3页中文简洁演示，仅使用这些合成数值，标明用于系统验收。" }, { validate: d => d?.slides?.length > 0 });
    await check("dcf:public-company-run", "/api/dcf", { company: "Microsoft (MSFT) — 系统验收，不作交易建议" }, { validate: d => d?.valuation && d?.html?.length > 100 && /microsoft/i.test(d.html) });
    }
  }
  if (process.argv.includes("--research") || process.argv.includes("--resume-research")) {
    const cases = [
      ["diligence", { company: "Microsoft", notes: "系统验收，基于公开资料，简洁输出并标记缺口。" }],
      ["ic-memo", { target: "Microsoft", dealContext: "合成验收场景，无真实交易；拟研究少数股权投资，未知对价请留空。" }],
      ["industry-chain", { industry: "铅笔", regions: "中国" }],
      ["investor-tracking", { names: "Berkshire Hathaway", period: "2026年" }],
      ["ma-scan", { keyword: "Microsoft" }],
      ["pe-portfolio", { fund: "Blackstone" }],
    ];
    for (const [taskType, input] of (process.argv.includes("--resume-research") ? [] : cases)) {
      const path = taskType === "diligence" ? "/api/diligence/jobs" : "/api/research/jobs";
      const body = { taskType, input, idempotencyKey: `cloud-proof:${randomUUID()}` };
      const submitted = await check(`${taskType}:submit`, path, body, { validate: d => typeof d?.jobId === "string" });
      if (submitted.passed) { evidence.jobs.push({ taskType, path, jobId: submitted.data.jobId, state: "submitted" }); flush(); }
    }
    const deadline = Date.now() + 35 * 60_000;
    while (evidence.jobs.some(j => !["done", "failed", "cancelled"].includes(j.state)) && Date.now() < deadline) {
      for (const job of evidence.jobs.filter(j => !["done", "failed", "cancelled"].includes(j.state))) {
        const r = await a.get(`${job.path}/${job.jobId}`); const data = await r.json().catch(() => ({}));
        const state = data.status;
        if (state && state !== job.state) { job.state = state; console.log(JSON.stringify({ taskType: job.taskType, state })); flush(); }
        if (state === "done") {
          const report = await a.get(`${job.path}/${job.jobId}/report`);
          const body = await report.text();
          const passed = report.ok() && body.length > 500;
          evidence.checks.push({ label: `${job.taskType}:terminal-report`, passed, status: report.status(), bytes: Buffer.byteLength(body), sha256: createHash("sha256").update(body).digest("hex") });
          await check(`${job.taskType}:cross-user-denied`, `${job.path}/${job.jobId}`, undefined, { client: b, expected: [403, 404] });
        } else if (["failed", "cancelled"].includes(state)) {
          evidence.checks.push({ label: `${job.taskType}:terminal-report`, passed: false, state }); flush();
        }
      }
      if (evidence.jobs.some(j => !["done", "failed", "cancelled"].includes(j.state))) await new Promise(resolve => setTimeout(resolve, 15_000));
    }
    for (const job of evidence.jobs.filter(j => j.state !== "done")) evidence.checks.push({ label: `${job.taskType}:completed`, passed: false, state: job.state });
  }
} finally { flush(); await a.dispose(); await b.dispose(); }
if (evidence.checks.some(c => !c.passed)) process.exitCode = 1;
