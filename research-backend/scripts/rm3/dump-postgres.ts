#!/usr/bin/env tsx
/** Create the RM-3B data-only custom dump without putting credentials in argv. */
import { spawn } from "node:child_process";
import { chmodSync, existsSync, readFileSync, statSync } from "node:fs";
import { basename, resolve } from "node:path";
import { sha256Hex } from "../rm2/inventory";

const HOST = "aws-0-ap-southeast-1.pooler.supabase.com";
const USER = "osbornmodel_migrator.xwawomhbenqjexuqiniv";
const EXPECTED_OUTPUT = "/tmp/osbornmodel-rm3b-research-20260803.dump";

function safeError(value: string): string {
  return value.split("\n", 1)[0]!.replace(/postgres(?:ql)?:\/\/\S+/gi, "[database-url-redacted]");
}

async function main(): Promise<void> {
  const passwordPath = process.env.RM3_DUMP_PASSWORD_PATH;
  const caPath = process.env.RM3_DUMP_CA_PATH;
  const output = resolve(process.env.RM3_DUMP_OUTPUT_PATH ?? EXPECTED_OUTPUT);
  if (!passwordPath || !caPath) throw new Error("RM3_DUMP_PASSWORD_PATH and RM3_DUMP_CA_PATH are required");
  if (output !== EXPECTED_OUTPUT) throw new Error(`refusing output: expected ${basename(EXPECTED_OUTPUT)}`);
  if (existsSync(output)) throw new Error("refusing to overwrite an existing RM-3B dump");
  const password = readFileSync(passwordPath, "utf8").trim();
  if (!password) throw new Error("migrator password file is empty");
  readFileSync(caPath);
  const args = [
    "--host", HOST,
    "--port", "5432",
    "--username", USER,
    "--dbname", "postgres",
    "--format", "custom",
    "--data-only",
    "--schema", "research",
    "--file", output,
  ];
  const result = await new Promise<{ code: number | null; stderr: string }>((resolveChild, rejectChild) => {
    const child = spawn("pg_dump", args, {
      env: {
        ...process.env,
        PGPASSWORD: password,
        PGSSLMODE: "verify-full",
        PGSSLROOTCERT: caPath,
        PGAPPNAME: "osbornmodel-rm3b-restore-drill-dump",
      },
      stdio: ["ignore", "ignore", "pipe"],
    });
    let stderr = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => { stderr += chunk; });
    child.on("error", rejectChild);
    child.on("close", (code) => resolveChild({ code, stderr }));
  });
  if (result.code !== 0) throw new Error(`pg_dump failed (${result.code}): ${safeError(result.stderr)}`);
  chmodSync(output, 0o600);
  const bytes = readFileSync(output);
  process.stdout.write(`${JSON.stringify({
    verdict: "PASS",
    output: basename(output),
    sizeBytes: statSync(output).size,
    mode: "0600",
    sha256: sha256Hex(bytes),
    source: "Supavisor session mode (5432)",
    tls: "verify-full with pinned CA",
  })}\n`);
}

void main().catch((error) => {
  console.error(safeError((error as { message?: string }).message ?? String(error)));
  process.exit(1);
});
