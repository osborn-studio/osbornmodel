// 工作包 1（RM-4 dependency + CI hygiene）：ESLint 9 flat config 合约。
//
// portal-v2 之前 `npm run lint` 是裸 `eslint` 且没有配置文件——ESLint 9 完全走
// 不通（"couldn't find an eslint.config"），CI 才会把 lint 这个 gate 静默地
// "跳过"。工作包 1 的一部分是让 lint 变成真正的 blocking gate：
//   1. eslint.config.mjs 存在，
//   2. 用 Next 16 官方的 flat exports（eslint-config-next/*），
//   3. 不能整段禁用规则来"骗绿"（no `rules: { ... : "off" }` 大集合），
//   4. `npm run lint` 退出码为 0 —— 这个下面在 portal-v2 build/test 通道里
//      直接跑，测试文件本身也顺带把 config 文件存在性和形状锁死。
import { readFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ESLint } from "eslint";

const here = dirname(fileURLToPath(import.meta.url));
const portalRoot = resolve(here, "..");

describe("ESLint 9 flat config 合约", () => {
  const configPath = join(portalRoot, "eslint.config.mjs");

  it("resolves CommonJS helpers without weakening React source rules", async () => {
    const eslint = new ESLint({ cwd: portalRoot });
    const [helper] = await eslint.lintText("module.exports = {};\n", {
      filePath: "tests/portfolio-review/offline-font-responses.cjs",
    });
    expect(helper.errorCount).toBe(0);
    const react = await eslint.calculateConfigForFile("components/finance/PortfolioReview.tsx");
    expect(react.rules["react-hooks/set-state-in-effect"][0]).toBe(1);
    expect(react.rules["react-hooks/rules-of-hooks"][0]).toBe(2);
  });

  it("eslint.config.mjs 必须存在（ESLint 9 默认只读 flat config）", () => {
    expect(existsSync(configPath)).toBe(true);
  });

  it("必须真正从 eslint-config-next 的 flat exports 引入（不允许自造 shim）", () => {
    const src = readFileSync(configPath, "utf8");
    // Next 16 官方推荐 core-web-vitals + typescript 两个 flat 子出口。
    expect(src).toMatch(/from\s+['"]eslint-config-next\/core-web-vitals['"]/);
    expect(src).toMatch(/from\s+['"]eslint-config-next\/typescript['"]/);
  });

  it('不允许"骗绿"：不得整段 rules 关掉核心规则', () => {
    const src = readFileSync(configPath, "utf8");
    // 允许明确、写了理由的针对性关闭（例如给 tests/**/* 关一条规则），
    // 但不允许"整段关一堆规则"的偷懒模式。两个信号：
    //   (1) 不允许 `all: "off"` / `all: 'off'`（no blanket disable）；
    //   (2) 不允许直接 /* eslint-disable */（file-level opt-out）。
    //   (3) 下面列的核心规则必须不被文本级 override 到 "off"。
    const forbidBlanket = [/\ball\s*:\s*['"]off['"]/, /\/\*\s*eslint-disable\s+\*\//];
    for (const re of forbidBlanket) {
      expect(src, `blanket disable found: ${re}`).not.toMatch(re);
    }
    const criticalRules = [
      "no-unused-vars",
      "@typescript-eslint/no-unused-vars",
      "react-hooks/rules-of-hooks",
      "@next/next/no-html-link-for-pages",
    ];
    for (const rule of criticalRules) {
      const disablePattern = new RegExp(String.raw`["']` + rule.replace(/[/\-]/g, "\\$&") + String.raw`["']\s*:\s*["']off["']`);
      expect(src, `must not disable ${rule}`).not.toMatch(disablePattern);
    }
  });

  it("package.json 的 lint 脚本必须真的调 eslint（不能悄悄改成 no-op）", () => {
    const pkg = JSON.parse(readFileSync(join(portalRoot, "package.json"), "utf8"));
    expect(pkg.scripts?.lint).toBeTruthy();
    expect(pkg.scripts.lint).toMatch(/\beslint\b/);
    // 明确禁止"echo skip"这种伪脚本
    expect(pkg.scripts.lint).not.toMatch(/echo\s+skip|:\s*true|# skip/i);
  });
});
