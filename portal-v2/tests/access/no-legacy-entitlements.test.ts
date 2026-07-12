import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

// 退役守卫（checker S1）：请求路径上不得再有 tier entitlements 引擎的任何残留。
// 扫描 lib/ 与 app/ 全量 .ts/.tsx，任何以下出现即 FAIL：
//   (a) isEntitled 标识符（import 或调用）——退役 auth-server 消费者；
//   (b) access/entitlements 模块 import；
//   (c) .from("entitlements") 直接读表 —— 退役 page-guard 消费者（仅禁 import 会漏掉它）。
const ROOTS = ["lib", "app"].map((d) => resolve(__dirname, "..", "..", d));

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) {
      if (name === "node_modules" || name === ".next") continue;
      out.push(...walk(p));
    } else if (/\.tsx?$/.test(name)) {
      out.push(p);
    }
  }
  return out;
}

const FORBIDDEN: { label: string; re: RegExp }[] = [
  { label: "isEntitled identifier", re: /\bisEntitled\b/ },
  { label: "access/entitlements module import", re: /from\s+['"][^'"]*access\/entitlements['"]/ },
  { label: `.from("entitlements") table read`, re: /\.from\(\s*['"]entitlements['"]\s*\)/ },
];

describe("legacy tier-entitlements engine retired from request path", () => {
  const files = ROOTS.flatMap(walk);

  it("scans a non-trivial number of lib/+app source files", () => {
    expect(files.length).toBeGreaterThan(10);
  });

  for (const { label, re } of FORBIDDEN) {
    it(`no ${label} anywhere under lib/ or app/`, () => {
      const hits = files.filter((f) => re.test(readFileSync(f, "utf8")));
      expect(hits, `forbidden pattern [${label}] found in:\n${hits.join("\n")}`).toEqual([]);
    });
  }
});
