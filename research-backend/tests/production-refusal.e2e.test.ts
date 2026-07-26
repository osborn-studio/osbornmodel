// RM-2 Gate B2：真实入口进程级证明（不是单元层的注入 exit）。
// 不变量：生产模式下 provider 配置缺失/为 mock 时，进程【永远走不到 serve()】——
// 因此 /ready 不可能返回 200，外部探活不可能被一个在提供假研究的实例满足。
// 断言：真实 `node --import tsx src/index.ts` 退出码 78、端口无监听、启动横幅从未打印。
//
// 该测试显式构造子进程环境（不继承 process.env），使宿主机上任何游离的
// PRIMARY_PROVIDER/… 都不可能影响结论。
import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer, connect } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { checkAbi, loadRuntimeSpec } from "../src/abi-check";

const here = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(here, "..");

const tmp = mkdtempSync(join(tmpdir(), "rm2-prod-refusal-"));
const dataRoot = join(tmp, "data-root");
mkdirSync(dataRoot, { recursive: true });
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

// 本机/CI 的运行时是否满足 RM-1 ABI 门禁。
// checker P2 处置：ABI 不匹配时真实入口会先死在 ABI 门（同样 exit 78），
// 于是「退出 78」这一断言会在【没有走到 provider 守卫】的情况下也成立 —— 那就是假绿。
// 因此不匹配时整文件 SKIP（并打一行醒目原因），绝不记为一次 provider 拒绝的通过。
// CI 把 node 钉在 runtime.json 的同一小版本（研究后端 workflow 显式断言），故正常情况下必然执行；
// 若某次 CI 出现 skipped，说明运行时已偏离钉死规格，本身就是要处理的信号。
const abiMismatch = checkAbi(loadRuntimeSpec(), {
  node: process.versions.node,
  abi: process.versions.modules,
});
if (abiMismatch) {
  console.warn(
    `[production-refusal.e2e] SKIPPED：运行时与 runtime.json 不匹配（${abiMismatch}）——` +
      `真实入口会先死在 ABI 门，无法证明 provider 守卫，故不记为通过。`,
  );
}

function freePort(): Promise<number> {
  return new Promise((res, rej) => {
    const s = createServer();
    s.on("error", rej);
    s.listen(0, "127.0.0.1", () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => res(port));
    });
  });
}

/** 端口上是否有监听者（连接被拒 ⇒ 无监听）。 */
function isListening(port: number): Promise<boolean> {
  return new Promise((res) => {
    const sock = connect({ port, host: "127.0.0.1" });
    const done = (v: boolean) => {
      sock.destroy();
      res(v);
    };
    sock.on("connect", () => done(true));
    sock.on("error", () => done(false));
    setTimeout(() => done(false), 2000);
  });
}

interface Run {
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  /** 子进程存活期间是否【任何一刻】接受过 TCP 连接（checker P2：退出后再看端口证明不了瞬时监听）。 */
  everListened: boolean;
}

function spawnBackend(env: Record<string, string>): { child: ChildProcess; done: Promise<Run> } {
  const child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
    cwd: backendRoot,
    // 显式最小环境：不继承宿主 env，杜绝游离 provider 变量污染结论。
    env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout?.on("data", (d) => {
    stdout += String(d);
  });
  child.stderr?.on("data", (d) => {
    stderr += String(d);
  });
  const done = new Promise<Run>((res) => {
    child.on("exit", (code, signal) => res({ code, signal, stdout, stderr, everListened: false }));
  });
  return { child, done };
}

/**
 * 跑到退出为止；超过 ms 仍未退出 ⇒ SIGKILL 并如实返回（code=null/signal=SIGKILL），
 * 让「该拒绝却起来了」表现为断言失败而不是挂死。
 * 全程以 25ms 间隔探端口（checker P2）：退出后再看端口只能证明"现在没人听"，
 * 这里要证明的是【从未】监听过 —— 哪怕只监听了一瞬间也会被记下。
 */
async function runToExit(port: number, env: Record<string, string>, ms: number): Promise<Run> {
  const { child, done } = spawnBackend(env);
  let everListened = false;
  let polling = true;
  const poller = (async () => {
    while (polling) {
      if (await isListening(port)) {
        everListened = true;
        return;
      }
      await new Promise((r) => setTimeout(r, 25));
    }
  })();
  const timer = setTimeout(() => child.kill("SIGKILL"), ms);
  try {
    const run = await done;
    polling = false;
    await poller;
    return { ...run, everListened };
  } finally {
    polling = false;
    clearTimeout(timer);
  }
}

/** 轮询直到端口有监听或超时。 */
async function waitForListen(port: number, ms: number): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (await isListening(port)) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

describe.skipIf(abiMismatch !== null)("生产模式 provider 缺失 → 进程级 fail-closed（真实入口）", () => {
  it(
    "无任何 provider 配置：退出 78、全程无监听、serve() 从未执行",
    async () => {
      const port = await freePort();
      const run = await runToExit(
        port,
        {
          NODE_ENV: "production",
          DATA_ROOT: dataRoot,
          DATABASE_PATH: join(dataRoot, "refusal.db"),
          BACKEND_API_KEY: "k",
          PORT: String(port),
        },
        20_000,
      );

      expect(run.code, `进程未以 78 退出（signal=${run.signal}）；stdout=${run.stdout}`).toBe(78);
      // serve() 之后才打印的启动横幅 —— 出现即意味着已对外监听。
      expect(run.stdout).not.toContain("research-backend :");
      expect(run.everListened, "子进程曾经监听过端口").toBe(false);
      expect(await isListening(port)).toBe(false);
      // 必须是死在 provider 守卫上，而不是任何别的门（否则就是假绿）。
      expect(run.stderr).toContain("[startup] FATAL config");
      expect(run.stderr).toContain("PRIMARY_PROVIDER");
      expect(run.stderr).not.toContain("[abi-check] FATAL");
    },
    60_000,
  );

  it(
    "显式 PRIMARY_PROVIDER=mock：同样退出 78、全程无监听",
    async () => {
      const port = await freePort();
      const run = await runToExit(
        port,
        {
          NODE_ENV: "production",
          DATA_ROOT: dataRoot,
          DATABASE_PATH: join(dataRoot, "refusal2.db"),
          BACKEND_API_KEY: "k",
          PORT: String(port),
          PRIMARY_PROVIDER: "mock",
          VERIFIER_PROVIDER: "mock",
          SEARCH_PROVIDER: "mock",
        },
        20_000,
      );

      expect(run.code, `进程未以 78 退出（signal=${run.signal}）；stdout=${run.stdout}`).toBe(78);
      expect(run.stdout).not.toContain("research-backend :");
      expect(run.everListened, "子进程曾经监听过端口").toBe(false);
      expect(run.stderr).toContain("[startup] FATAL config");
      expect(run.stderr).toContain("PRIMARY_PROVIDER");
      expect(run.stderr).not.toContain("[abi-check] FATAL");
    },
    60_000,
  );

  // 反向对照：证明上面的 78 不是「随便什么原因都退 78」——
  // 同样的生产环境配齐真实 provider 后，进程必须真的起来并监听。
  it(
    "对照：生产 + 全套真实 provider → 正常监听（守卫不误伤合法配置）",
    async () => {
      const port = await freePort();
      const { child, done } = spawnBackend({
        NODE_ENV: "production",
        DATA_ROOT: dataRoot,
        DATABASE_PATH: join(dataRoot, "control.db"),
        BACKEND_API_KEY: "k",
        PORT: String(port),
        PRIMARY_PROVIDER: "anthropic",
        PRIMARY_API_KEY: "fixture-not-a-real-key",
        VERIFIER_PROVIDER: "anthropic",
        VERIFIER_API_KEY: "fixture-not-a-real-key",
        SEARCH_PROVIDER: "router",
        BRAVE_SEARCH_API_KEY: "fixture-not-a-real-key",
      });
      const listened = await waitForListen(port, 30_000);
      child.kill("SIGKILL");
      const run = await done;
      expect(listened, `子进程未监听；stderr=${run.stderr}`).toBe(true);
    },
    60_000,
  );
});
