// 工作包 1（RM-4 dependency + CI hygiene）：Node 版本 pin 一致性契约。
//
// 一次 npm ci 之所以在开发机上绿、在 CI 上红，最常见的原因就是这两个环境
// 装了不同 patch 的 Node（尤其是 npm 下的 optionalDependencies 差异 + 原生
// 模块的 ABI 差异）。这个测试把每一份"我们希望大家用同一个 Node"的声明
// 全部收进来，任何一个漂移都会让这一个测试变红。
//
// runtime.json 是唯一真相源：其他所有 pin 必须与它逐字节相等（一个 patch 也不差）。
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(here, "..");
const repoRoot = resolve(backendRoot, "..");

const runtime = JSON.parse(readFileSync(join(backendRoot, "runtime.json"), "utf8")) as {
  node: string;
  abi: string;
};
const NODE_PIN = runtime.node;

describe("Node pin 一致性（runtime.json 是唯一真相源）", () => {
  it(`runtime.json 自身必须是完整 major.minor.patch，且当前设为 ${NODE_PIN}`, () => {
    expect(NODE_PIN).toMatch(/^\d+\.\d+\.\d+$/);
    // 工作包 1 目标 pin：22.23.1（Node 22 当前 LTS patch，ABI 127 与 better-sqlite3 兼容）
    expect(NODE_PIN).toBe("22.23.1");
    expect(runtime.abi).toBe("127");
  });

  it("research-backend/.nvmrc 与 runtime.json 完全一致", () => {
    const nvmrc = readFileSync(join(backendRoot, ".nvmrc"), "utf8").trim();
    expect(nvmrc).toBe(NODE_PIN);
  });

  it("research-backend/.node-version 与 runtime.json 完全一致（Volta/asdf/fnm 都读它）", () => {
    const nv = readFileSync(join(backendRoot, ".node-version"), "utf8").trim();
    expect(nv).toBe(NODE_PIN);
  });

  it("research-backend/package.json engines.node 精确等于 runtime.json（不允许 range）", () => {
    const pkg = JSON.parse(readFileSync(join(backendRoot, "package.json"), "utf8"));
    expect(pkg.engines?.node).toBe(NODE_PIN);
  });

  it("research-backend/Dockerfile 基础镜像 tag 精确包含 runtime.json 的 patch", () => {
    const df = readFileSync(join(backendRoot, "Dockerfile"), "utf8");
    // FROM node:22.23.1-slim@sha256:...
    const re = new RegExp(String.raw`^FROM\s+node:` + NODE_PIN.replace(/\./g, "\\.") + String.raw`-slim@sha256:[0-9a-f]{64}\b`, "m");
    expect(df).toMatch(re);
  });

  // GitHub Actions workflows: every setup-node@v4 node-version must be the exact pin.
  // Floating "22" or "22.22.x" reintroduces exactly the drift this test exists to prevent.
  const workflowDir = join(repoRoot, ".github", "workflows");
  it("所有 workflow 里的 actions/setup-node 都必须精确写 runtime.json 的 patch（禁止裸 22 / 22.22.x）", () => {
    // Only run if the workflow dir exists (research-backend has been vendored elsewhere in the past).
    if (!existsSync(workflowDir)) {
      return;
    }
    const files = readdirSync(workflowDir).filter((f: string) => f.endsWith(".yml") || f.endsWith(".yaml"));
    const drifts: string[] = [];
    for (const f of files) {
      const text = readFileSync(join(workflowDir, f), "utf8");
      // Grab every `node-version:` value.
      const matches = text.matchAll(/^\s*node-version:\s*['"]?([^'"\n#]+)['"]?/gm);
      for (const m of matches) {
        const val = m[1].trim();
        if (val !== NODE_PIN) {
          drifts.push(`${f}: node-version=${val}`);
        }
      }
    }
    expect(drifts, `these workflow node-version values are not the pinned ${NODE_PIN}:\n  - ${drifts.join("\n  - ")}`).toEqual([]);
  });
});
