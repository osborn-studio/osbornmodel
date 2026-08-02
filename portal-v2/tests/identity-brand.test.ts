import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const portalRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(portalRoot, "..");

function sourceFiles(root: string): string[] {
  return readdirSync(root).flatMap((name) => {
    const target = join(root, name);
    if (statSync(target).isDirectory()) return sourceFiles(target);
    return /\.(tsx?|json)$/.test(name) ? [target] : [];
  });
}

describe("OsbornModel identity", () => {
  it("does not expose the retired RE-Fund-AI brand in current product surfaces", () => {
    const files = [
      ...sourceFiles(join(portalRoot, "app")),
      ...sourceFiles(join(portalRoot, "components")),
      join(portalRoot, "lib", "hub-skills.json"),
    ];
    const offenders = files.filter((file) => readFileSync(file, "utf8").includes("RE-Fund-AI"));
    expect(offenders).toEqual([]);
  });

  it("uses OsbornModel package and operator-document identities", () => {
    const portalPackage = JSON.parse(readFileSync(join(portalRoot, "package.json"), "utf8"));
    const backendPackage = JSON.parse(readFileSync(join(repoRoot, "research-backend", "package.json"), "utf8"));
    expect(portalPackage.name).toBe("osbornmodel-portal");
    expect(backendPackage.name).toBe("osbornmodel-research-backend");

    for (const file of [
      join(repoRoot, "README.md"),
      join(repoRoot, "docs", "DEPLOY.md"),
      join(repoRoot, "docs", "VERIFY.md"),
      join(repoRoot, "research-backend", "DEPLOY.md"),
    ]) {
      expect(readFileSync(file, "utf8")).toContain("OsbornModel");
    }
  });
});
