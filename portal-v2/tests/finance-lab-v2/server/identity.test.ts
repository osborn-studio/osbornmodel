import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { KERNEL_DIGEST } from "../../../lib/finance-lab-v2/server/contract";
import { calculationsEnabled } from "../../../lib/finance-lab-v2/server/flags";

it("build-time artifact identity matches every shipped calculation source file", () => {
  const files = ["common.ts", "dcf.ts", "index.ts", "macro.ts", "series.ts"].map(path => ({ path, sha256: createHash("sha256").update(readFileSync(resolve(process.cwd(), "lib/finance-lab-v2/calculations", path))).digest("hex") }));
  expect(`sha256:${createHash("sha256").update(JSON.stringify(files)).digest("hex")}`).toBe(KERNEL_DIGEST);
});
it("production guard requires Vercel plus every persistence/history/replay/event flag", () => {
  const enabled = { VERCEL: "1", FINANCE_LAB_V2_CALCULATIONS_ENABLED: "true", RUN_PERSISTENCE_ENABLED: "true", RUN_HISTORY_ENABLED: "true", RUN_REPLAY_ENABLED: "true", FINANCE_TRIAL_EVENTS_ENABLED: "true" };
  expect(calculationsEnabled(enabled)).toBe(true);
  for (const key of Object.keys(enabled)) expect(calculationsEnabled({ ...enabled, [key]: undefined })).toBe(false);
  expect(calculationsEnabled({ ...enabled, VERCEL: "0", NODE_ENV: "development" })).toBe(false);
});
