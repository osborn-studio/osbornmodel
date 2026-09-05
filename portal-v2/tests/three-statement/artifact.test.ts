import { expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import manifest from "@/lib/finance-kernels/three-statement/manifest.json";
it("pins every cloud kernel file and the additive migration to the verified release", () => {
  const hash = createHash("sha256");
  for (const file of manifest.files) {
    hash.update(file + "\0"); hash.update(readFileSync(new URL(`../../lib/finance-kernels/three-statement/${file}`, import.meta.url))); hash.update("\0");
  }
  expect("sha256:" + hash.digest("hex")).toBe(manifest.digest);
  expect(manifest.sourceCommit).toBe("49c72dd654204251a38de06cdd85e84dde2b287d");
  const sql = readFileSync(new URL("../../supabase/migrations/0023_finance_three_statement.sql", import.meta.url), "utf8");
  expect(sql).toContain(manifest.digest); expect(sql).toContain("before insert on public.model_runs");
  expect(sql).toContain("finance.three-statement-forecast");
});

it("retains verified fixture, minimal upstream extraction and MIT bytes without a local checkout", () => {
 expect(createHash("sha256").update(readFileSync(new URL("../../lib/finance-kernels/three-statement/fixture.json", import.meta.url))).digest("hex")).toBe("750879a1ec64aaa143a3e16eaf0e5052fb2859bcd9e973f81dde198b0ecf8cd3");
 expect(createHash("sha256").update(readFileSync(new URL("../../lib/finance-kernels/three-statement/upstream.ts", import.meta.url))).digest("hex")).toBe("5fa8125499404c8fd9934198ea31cf16360403f8c581de67b408059c0f694d76");
 expect(createHash("sha256").update(readFileSync(new URL("../../lib/finance-kernels/three-statement/LICENSE", import.meta.url))).digest("hex")).toBe("e810e45844a8e38c14c3098b2f086b5a9a10843bc0745e06982215724335dc48");
});
