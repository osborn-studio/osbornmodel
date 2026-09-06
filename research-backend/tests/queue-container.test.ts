// RM-3A：真实镜像 + 真实卷的容器重启证明。
//
// 前面的用例都在裸 Node 进程里跑；这一条以 NODE_ENV=test 跑**生产镜像本身**，用**命名卷**做持久化，
// 在任务正在跑的时候 `docker restart`，然后证明任务被恢复重投，而不是被判失败。
//
// 需要 docker，因此默认跳过；由 CI 的 docker-build job（镜像已构建）与本地取证时开启：
//   RM3A_DOCKER=1 RM3A_IMAGE=<tag> npx vitest run tests/queue-container.test.ts
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { afterAll, describe, expect, it } from "vitest";

const execFileAsync = promisify(execFile);
const ENABLED = process.env.RM3A_DOCKER === "1" && !!process.env.RM3A_IMAGE;
const IMAGE = process.env.RM3A_IMAGE ?? "";
const NAME = "rm3a-restart-proof";
const LEASE_MS = 6_000;   // 刻意调短：kill -9 用例要等租约自然过期
const VOLUME = "rm3a-restart-data";
const NETWORK = "rm3a-restart-net";
const BLACKHOLE = "rm3a-blackhole";
const PORT = 18992;
const API_KEY = "rm3a-fixture-key";

const sh = async (cmd: string, args: string[], timeout = 120_000): Promise<string> => {
  const { stdout } = await execFileAsync(cmd, args, { timeout, maxBuffer: 16 * 1024 * 1024 });
  return stdout;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 失败时把容器日志与队列现状一起打出来 —— CI 上没有第二次机会做现场取证。 */
async function diagnostics(label: string): Promise<string> {
  const logs = await sh("docker", ["logs", "--tail", "80", NAME]).catch((e) => `(no logs: ${e})`);
  const rows = await queueRows().catch((e) => [{ error: String(e) }] as unknown[]);
  return `\n=== ${label} ===\n--- job_queue ---\n${JSON.stringify(rows)}\n--- container logs ---\n${logs}`;
}

/** 在容器内直接读队列表（镜像里没有 sqlite3 CLI，用它自带的 better-sqlite3）。 */
async function queueRows(): Promise<{ job_id: string; state: string; attempts: number; last_error: string | null }[]> {
  const out = await sh("docker", [
    "exec", "-w", "/app", NAME, "node", "-e",
    `const D=require('better-sqlite3');const d=new D(process.env.DATABASE_PATH,{readonly:true});` +
    `console.log(JSON.stringify(d.prepare("select job_id,state,attempts,last_error from job_queue").all()));`,
  ]);
  return JSON.parse(out.trim().split("\n").pop() as string);
}

async function jobRow(id: string): Promise<{ status: string; error: string | null } | undefined> {
  const out = await sh("docker", [
    "exec", "-w", "/app", NAME, "node", "-e",
    `const D=require('better-sqlite3');const d=new D(process.env.DATABASE_PATH,{readonly:true});` +
    `console.log(JSON.stringify(d.prepare("select status,error from jobs where id=?").get(${JSON.stringify(id)})??null));`,
  ]);
  return JSON.parse(out.trim().split("\n").pop() as string) ?? undefined;
}

async function waitReady(timeoutMs = 60_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/ready`);
      if (r.ok && (await r.json() as { ready: boolean }).ready) return;
    } catch { /* 容器还没起来 */ }
    await sleep(500);
  }
  throw new Error(`container not ready: ${await sh("docker", ["logs", NAME]).catch(() => "(no logs)")}`);
}

async function cleanup(): Promise<void> {
  await sh("docker", ["rm", "-f", NAME]).catch(() => "");
  await sh("docker", ["rm", "-f", BLACKHOLE]).catch(() => "");
  await sh("docker", ["volume", "rm", VOLUME]).catch(() => "");
  await sh("docker", ["network", "rm", NETWORK]).catch(() => "");
}

afterAll(async () => {
  if (!ENABLED) return;
  await cleanup();
});

describe.skipIf(!ENABLED)("RM-3A 容器重启：真实镜像、真实卷、任务跑到一半被重启", () => {
  it("重启后任务被恢复重投，而不是写死 status=failed『服务重启，任务中断』", async () => {
    await cleanup();
    await sh("docker", ["volume", "create", VOLUME]);
    await sh("docker", ["network", "create", NETWORK]);

    // 「黑洞」provider：接受 TCP 连接但永不回应，于是任务**确定性地**挂在
    // 网络调用上，"重启时任务正在跑"这个前提是真成立而不是靠时序碰运气。
    //
    // 两次 CI 实测教训：
    //   1) 用 TEST-NET-1（192.0.2.1，不可路由）—— 本机一直挂着，GitHub runner 上
    //      立刻 unreachable，任务瞬间失败进退避，永远观察不到 leased；
    //   2) 只黑掉 LLM 还不够 —— 流水线**先**调搜索，runner 上 api.tavily.com 是通的，
    //      401 秒回，任务照样快速失败并把退避越滚越大（实测 attempts=5 时已经
    //      在 queued 里等好几分钟）。
    // 所以搜索也必须落进黑洞：黑洞以 root 运行并监听 443，再用 --add-host 把
    // api.tavily.com 指到它 —— TLS 握手就此挂住。用同一个镜像，无新依赖。
    await sh("docker", [
      "run", "-d", "--name", BLACKHOLE, "--network", NETWORK, "--entrypoint", "node", "--user", "root",
      IMAGE, "-e",
      "const net=require('net');for (const p of [8080,443]) net.createServer(() => {}).listen(p);",
    ]);
    const blackholeIp = (await sh("docker", [
      "inspect", "-f", "{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}", BLACKHOLE,
    ])).trim();
    expect(blackholeIp, "黑洞容器必须拿到网络地址").toMatch(/^\d+\.\d+\.\d+\.\d+$/);

    await sh("docker", [
      "run", "-d", "--name", NAME, "-p", `${PORT}:8990`, "--network", NETWORK,
      "--add-host", `api.tavily.com:${blackholeIp}`,
      // Same image/entrypoint; local blackhole providers require explicit non-production mode.
      "-e", "NODE_ENV=test",
      "-e", `BACKEND_API_KEY=${API_KEY}`,
      "-e", "PRIMARY_PROVIDER=openai-compat", "-e", "PRIMARY_API_KEY=rm3a-fixture-not-a-real-key",
      "-e", `PRIMARY_BASE_URL=http://${BLACKHOLE}:8080`,
      "-e", "VERIFIER_PROVIDER=openai-compat", "-e", "VERIFIER_API_KEY=rm3a-fixture-not-a-real-key",
      "-e", `VERIFIER_BASE_URL=http://${BLACKHOLE}:8080`,
      "-e", "SEARCH_PROVIDER=tavily", "-e", "SEARCH_API_KEY=rm3a-fixture-not-a-real-key",
      "-e", "JOB_TIMEOUT_MS=600000",
      "-e", `JOB_LEASE_MS=${LEASE_MS}`,
      // 投递上限调高：本用例要连着做 SIGTERM 重启 + kill -9 两轮重投，
      // 用生产默认的 3 会让第二幕撞到死信上限，测试就在证明别的东西了。
      "-e", "JOB_MAX_ATTEMPTS=10",
      "-v", `${VOLUME}:/var/lib/osbornmodel`,
      IMAGE,
    ]);
    await waitReady();

    const created = await fetch(`http://127.0.0.1:${PORT}/jobs`, {
      method: "POST",
      headers: { Authorization: `Bearer ${API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ companyName: "RM3A Restart Proof Co" }),
    });
    expect(created.status).toBe(201);
    const jobId = ((await created.json()) as { jobId: string }).jobId;

    // 等到它真的被认领并跑起来（挂在黑洞 provider 的调用上）
    const deadline = Date.now() + 60_000;
    let leasedBefore = false;
    while (Date.now() < deadline) {
      const rows = await queueRows();
      if (rows.some((r) => r.job_id === jobId && r.state === "leased")) { leasedBefore = true; break; }
      await sleep(250);
    }
    expect(leasedBefore, `任务应当已被认领并处于 leased${await diagnostics("before restart")}`).toBe(true);

    // 任务跑到一半 → 重启容器（docker restart = SIGTERM 优雅停机 + 重新启动）
    await sh("docker", ["restart", "-t", "20", NAME]);
    await waitReady();

    // 断言 1：任务条目还在，且**没有**进入终态失败
    const rows = await queueRows();
    const entry = rows.find((r) => r.job_id === jobId);
    expect(entry, "队列条目必须在重启后仍然存在（durable）").toBeDefined();
    expect(["queued", "leased"]).toContain(entry?.state);
    expect(entry?.state).not.toBe("dead");

    // 断言 2：业务行绝不能带旧实现那句"服务重启，任务中断"
    const job = await jobRow(jobId);
    expect(job).toBeDefined();
    expect(job?.error ?? "").not.toContain("服务重启");

    // 断言 3：工作确实**继续**了 —— 重启后它被重新认领（attempts 增长到 ≥2）
    const resumeDeadline = Date.now() + 60_000;
    let resumed = false;
    while (Date.now() < resumeDeadline) {
      const r = (await queueRows()).find((x) => x.job_id === jobId);
      if (r && r.state === "leased" && r.attempts >= 2) { resumed = true; break; }
      await sleep(500);
    }
    expect(resumed, `重启后任务必须被重新认领（工作继续，而不是丢失）${await diagnostics("after restart")}`).toBe(true);

    // ── 第二幕（codex review round 1 的 P2）：上面走的是 docker restart = SIGTERM，
    // 证明的是优雅排水那条路。这里补上**完全没有优雅路径**的那条：docker kill -s KILL。
    // 容器被硬杀，租约留在数据库里，只能靠自然过期被回收。
    const attemptsBeforeKill = (await queueRows()).find((r) => r.job_id === jobId)!.attempts;
    await sh("docker", ["kill", "-s", "KILL", NAME]);
    const exitCode = (await sh("docker", ["inspect", "-f", "{{.State.ExitCode}}", NAME])).trim();
    expect(exitCode, "SIGKILL 必须体现为非优雅退出码 137").toBe("137");

    await sh("docker", ["start", NAME]);
    await waitReady();

    // 硬杀之后任务依旧不是失败态，且租约过期后被重新认领
    const killDeadline = Date.now() + 60_000;
    let resumedAfterKill = false;
    while (Date.now() < killDeadline) {
      const r = (await queueRows()).find((x) => x.job_id === jobId);
      if (r && r.state === "leased" && r.attempts > attemptsBeforeKill) { resumedAfterKill = true; break; }
      expect(r?.state).not.toBe("dead");
      await sleep(500);
    }
    expect(resumedAfterKill, `kill -9 之后任务必须靠租约过期被回收重投${await diagnostics("after kill -9")}`).toBe(true);
    const jobAfterKill = await jobRow(jobId);
    expect(jobAfterKill?.error ?? "").not.toContain("服务重启");
  }, 420_000);
});
