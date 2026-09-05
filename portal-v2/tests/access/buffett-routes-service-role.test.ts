import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

// WP-2D 结构守卫：Buffett workflow 路由（含契约 helper）永不接触 service-role
// 客户端 —— 凭据只存在于 lib/supabase/admin.ts，经
// lib/workflows/buffett-system-flow/server.ts 唯一组合边界注入窄存储端口。
const ROUTES = resolve(__dirname, "..", "..", "app", "api", "workflows");

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

describe("Buffett workflow routes never touch service-role credentials", () => {
  const files = walk(ROUTES);

  it("scans the three WP-2D routes and their extracted handlers", () => {
    expect(files.map((f) => f.split("/").pop()).sort()).toEqual(["_handlers.ts", "route.ts", "route.ts", "route.ts"]);
  });

  it("has no supabaseAdmin usage or admin import anywhere under app/api/workflows", () => {
    for (const file of files) {
      const src = readFileSync(file, "utf8");
      expect(src, file).not.toMatch(/supabaseAdmin/);
      expect(src, file).not.toMatch(/from\s+['"][^'"]*supabase\/admin['"]/);
      expect(src, file).not.toMatch(/from\s+['"]@\/lib\/supabase/);
    }
  });

  it("the HTTP contract helper stays free of Supabase entirely", () => {
    const src = readFileSync(
      resolve(__dirname, "..", "..", "lib", "workflows", "buffett-system-flow", "http.ts"),
      "utf8",
    );
    expect(src).not.toMatch(/supabaseAdmin/);
    expect(src).not.toMatch(/from\s+['"][^'"]*supabase/);
  });
});
