// RM-1: fail-closed runtime/ABI startup gate.
// 背景：2026-07 Homebrew 把 /opt/homebrew/bin/node 升到 v26.5.0（ABI 147），
// 而 better-sqlite3 是按 ABI 127（node 22）编译的 → ERR_DLOPEN_FAILED，
// launchd 崩溃循环 ~5.6 天、48,400 次退出（证据见 docs/rm0/，分支 rm/rm0-baseline）。
// 该检查必须在 HTTP 服务监听之前运行；不匹配/加载失败 → exit(78)（EX_CONFIG），
// launchd 绝不能带着坏掉的原生模块继续对外服务。
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";

/** sysexits.h EX_CONFIG：配置错误，非瞬时故障。 */
export const EX_CONFIG = 78;

export interface RuntimeSpec {
  /** 钉死的 node 版本（process.versions.node），如 "22.22.1"。 */
  node: string;
  /** 钉死的原生模块 ABI（process.versions.modules），如 "127"。 */
  abi: string;
}

/**
 * 纯函数：比较实际运行时与钉死规格。
 * @returns 不匹配时返回一行可读的错误描述；匹配返回 null。
 */
export function checkAbi(expected: RuntimeSpec, actual: RuntimeSpec): string | null {
  if (actual.abi !== expected.abi) {
    return `runtime ABI mismatch: running node ${actual.node} (ABI ${actual.abi}) but better-sqlite3 is pinned to node ${expected.node} (ABI ${expected.abi}) — refusing to serve`;
  }
  if (actual.node !== expected.node) {
    return `runtime node version drift: running node ${actual.node} but runtime.json pins node ${expected.node} — refusing to serve`;
  }
  return null;
}

/** 读取 research-backend/runtime.json（与 src/ 同级）。 */
export function loadRuntimeSpec(): RuntimeSpec {
  const here = dirname(fileURLToPath(import.meta.url));
  const raw = readFileSync(join(here, "..", "runtime.json"), "utf8");
  const spec = JSON.parse(raw) as RuntimeSpec;
  if (typeof spec.node !== "string" || typeof spec.abi !== "string") {
    throw new Error("runtime.json must contain string fields: node, abi");
  }
  return spec;
}

function defaultLoadSqlite(): void {
  // 真正触发原生模块 dlopen + 一次最小 :memory: 打开，确保可用。
  const require = createRequire(import.meta.url);
  const Database = require("better-sqlite3") as typeof import("better-sqlite3");
  const db = new Database(":memory:");
  db.close();
}

export interface AssertRuntimeOptions {
  expected?: RuntimeSpec;
  actual?: RuntimeSpec;
  loadSqlite?: () => void;
  exit?: (code: number) => never;
  log?: (msg: string) => void;
}

/**
 * 启动断言：ABI 匹配 + better-sqlite3 实际可加载。任一失败 → 打一行日志并 exit(78)。
 * 所有依赖可注入，便于测试且与运行测试的 node 版本无关。
 */
export function assertRuntime(opts: AssertRuntimeOptions = {}): void {
  const log = opts.log ?? ((m: string) => console.error(m));
  const exit = opts.exit ?? ((code: number) => process.exit(code));
  const expected = opts.expected ?? loadRuntimeSpec();
  const actual = opts.actual ?? { node: process.versions.node, abi: process.versions.modules };
  const loadSqlite = opts.loadSqlite ?? defaultLoadSqlite;

  const mismatch = checkAbi(expected, actual);
  if (mismatch) {
    log(`[abi-check] FATAL ${mismatch} (exit ${EX_CONFIG})`);
    exit(EX_CONFIG);
    return; // 注入的 exit 可能不抛出；防御性返回
  }
  try {
    loadSqlite();
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    log(
      `[abi-check] FATAL better-sqlite3 failed to load under node ${actual.node} (ABI ${actual.abi}): ${detail} (exit ${EX_CONFIG})`,
    );
    exit(EX_CONFIG);
  }
}
