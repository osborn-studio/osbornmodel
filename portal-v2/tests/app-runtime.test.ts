import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { HUB_ROUTE } from "@/lib/hub-routes";
import hub from "@/lib/hub-skills.json";
import { APP_RUNTIME, appRuntimeInventory } from "@/lib/app-runtime";

describe("existing app deployment contract", () => {
  it("every routed skill has exactly one card and runtime entry", () => {
    const ids = hub.skills.map(s => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(hub.count).toBe(ids.length);
    expect(ids.sort()).toEqual(Object.keys(HUB_ROUTE).sort());
    expect(Object.keys(APP_RUNTIME).sort()).toEqual(Object.keys(HUB_ROUTE).sort());
    expect(appRuntimeInventory().every(app => app.route && app.dataMode)).toBe(true);
  });
  it("legacy launchers cannot rewrite a deployment or restart desktop dependencies", () => {
    for (const file of ["health.sh", "install.sh", "tunnel-sync.sh", "supervise.sh"]) {
      const source = readFileSync(resolve(__dirname, "../../ops", file), "utf8");
      expect(source).not.toMatch(/vercel\s+env|edgeone\s+pages|launchctl\s+(load|kickstart)|cloudflared\s+tunnel/);
    }
  });
  it("synchronous generation routes have a Node execution budget", () => {
    for (const route of ["dcf", "pitch", "review-analyzer"]) {
      const source = readFileSync(resolve(__dirname, `../app/api/${route}/route.ts`), "utf8");
      expect(source).toContain('runtime = "nodejs"');
      expect(source).toContain('maxDuration = 300');
      expect(source).toContain('timeoutMs: 240_000');
    }
  });
  it("all shared cloud proxy routes use the same Node fetch runtime", () => {
    for (const route of ["search", "dcf/recompute", "research/jobs", "research/jobs/[jobId]", "research/jobs/[jobId]/report", "diligence/jobs", "diligence/jobs/[jobId]", "diligence/jobs/[jobId]/report"]) {
      const source = readFileSync(resolve(__dirname, `../app/api/${route}/route.ts`), "utf8");
      expect(source).toContain('runtime = "nodejs"');
    }
  });
});
