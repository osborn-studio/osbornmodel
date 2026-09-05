import { expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import manifest from "@/lib/finance-kernels/company-onepager/manifest.json";
it("pins every cloud kernel file and the additive migration to the verified release", () => {
  const hash = createHash("sha256");
  for (const file of manifest.files) {
    hash.update(file + "\0"); hash.update(readFileSync(new URL(`../../lib/finance-kernels/company-onepager/${file}`, import.meta.url))); hash.update("\0");
  }
  expect("sha256:" + hash.digest("hex")).toBe(manifest.digest);
  expect(manifest.sourceCommit).toBe("49c72dd654204251a38de06cdd85e84dde2b287d");
  const sql = readFileSync(new URL("../../supabase/migrations/0022_finance_company_onepager.sql", import.meta.url), "utf8");
  expect(sql).toContain(manifest.digest); expect(sql).toContain("before insert on public.model_runs");
  expect(sql).toContain("research.company-onepager");
});
