import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve, relative } from "node:path";

// 结构性守卫（checker N1 / AC-A09）：请求路径上，除 policy-service 外，任何模块都不得为「变更」目的
// 导入 service-role 客户端（supabaseAdmin / @/lib/supabase/admin）。这把「唯一变更入口」变成可测的边界。
// 允许清单：
//   - lib/supabase/admin.ts  —— 定义 supabaseAdmin 本身；
//   - lib/access/policy-service.ts —— 唯一被授权的 service-role 变更模块。
const PORTAL = resolve(__dirname, "..", "..");
const ROOTS = ["lib", "app"].map((d) => resolve(PORTAL, d));
const ALLOW = new Set(["lib/supabase/admin.ts", "lib/access/policy-service.ts"]);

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

const IMPORT_RE = /from\s+['"](?:@\/lib\/supabase\/admin|[^'"]*\/supabase\/admin)['"]/;
const IDENT_RE = /\bsupabaseAdmin\b/;

describe("service-role client confined to policy-service (request path)", () => {
  const files = ROOTS.flatMap(walk);

  it("scans a non-trivial number of lib/+app source files", () => {
    expect(files.length).toBeGreaterThan(10);
  });

  it("only admin.ts (definition) and policy-service.ts reference the service-role client", () => {
    const offenders = files
      .filter((f) => {
        const src = readFileSync(f, "utf8");
        return IMPORT_RE.test(src) || IDENT_RE.test(src);
      })
      .map((f) => relative(PORTAL, f))
      .filter((rel) => !ALLOW.has(rel));
    expect(offenders, `unexpected service-role reference in:\n${offenders.join("\n")}`).toEqual([]);
  });

  it("app/admin/page.tsx no longer imports the service-role client (checker N6)", () => {
    const src = readFileSync(resolve(PORTAL, "app/admin/page.tsx"), "utf8");
    expect(IMPORT_RE.test(src)).toBe(false);
    expect(src).not.toContain("supabaseAdmin");
    // setTier tier-mutation 已退役（checker N6/N3）。
    expect(src).not.toContain("setTier");
    expect(src).not.toMatch(/update\(\s*\{\s*tier/);
  });
});
