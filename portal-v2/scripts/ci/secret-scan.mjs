#!/usr/bin/env node
// Dependency-free (stdlib-only) secret/PII basic check for CI.
//
// FAILS (exit 1) if any committed/staged file in the repo tree contains a
// value-shaped secret:
//   - PEM private key headers  (-----BEGIN ... PRIVATE KEY-----)
//   - SUPABASE_SERVICE_ROLE_KEY= with a real value (not a <placeholder>)
//   - full three-part JWTs      (eyJ........)
//   - sk- style API keys        (OpenAI / Anthropic)
//
// Tuned to match VALUES, not prose: mentioning "service role key" or the env
// var name in docs does not trip it; only a real assigned/embedded secret does.
//
// Excludes: node_modules, .next, .git (via `git ls-files` gitignore semantics),
// plus *.example, lockfiles, binary/blob extensions, and this script itself.

import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = execSync("git rev-parse --show-toplevel", { encoding: "utf8" }).trim();

// Committed (cached) + new untracked files, honoring .gitignore
// (so node_modules/.next never appear). NUL-delimited to survive odd names.
const listed = execSync("git ls-files --cached --others --exclude-standard -z", {
  cwd: root,
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
})
  .split(String.fromCharCode(0))
  .filter(Boolean);

const SELF = path.relative(root, new URL(import.meta.url).pathname);

const EXCLUDE_BASENAMES = new Set([
  "package-lock.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "npm-shrinkwrap.json",
  "bun.lockb",
]);

const BINARY_EXT = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".pdf", ".docx", ".xlsx",
  ".pptx", ".zip", ".gz", ".tar", ".woff", ".woff2", ".ttf", ".eot", ".mp4",
  ".mov", ".mp3", ".wav", ".bin", ".lockb",
]);

function skip(rel) {
  if (rel === SELF) return true; // never scan self (contains the patterns as literals)
  if (rel.endsWith(".example")) return true;
  const base = path.basename(rel);
  if (EXCLUDE_BASENAMES.has(base)) return true;
  if (BINARY_EXT.has(path.extname(rel).toLowerCase())) return true;
  return false;
}

// A SUPABASE_SERVICE_ROLE_KEY= value counts as a real secret only if it is not
// an obvious placeholder and looks substantial.
function isPlaceholder(v) {
  const t = v.trim().replace(/^["']|["']$/g, "");
  if (t.length < 20) return true;                 // e.g. "s", "a", ""
  if (/[<>${}]/.test(t)) return true;             // <service-role-key>, ${VAR}
  if (/^(your|my|the|placeholder|example|dummy|fake|test|changeme|xxx)/i.test(t)) return true;
  if (/^process\.env\b/.test(t)) return true;
  if (/^[*x._\-]+$/i.test(t)) return true;        // masked ****
  return false;
}

const checks = [
  {
    name: "PEM private key header",
    // Build the sentinel from pieces so this file never matches itself even if scanned.
    test: (line) => new RegExp("-----BEGIN [A-Z0-9 ]*" + "PRIVATE KEY-----").test(line),
  },
  {
    name: "full JWT token",
    test: (line) => /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}/.test(line),
  },
  {
    name: "sk- API key",
    test: (line) => /\bsk-(ant-api03-|proj-|live-|test-)?[A-Za-z0-9]{24,}\b/.test(line),
  },
  {
    name: "SUPABASE_SERVICE_ROLE_KEY assigned value",
    test: (line) => {
      const m = line.match(/SUPABASE_SERVICE_ROLE_KEY\s*=\s*(\S+)/);
      return m ? !isPlaceholder(m[1]) : false;
    },
  },
];

const NUL = String.fromCharCode(0);
const findings = [];

for (const rel of listed) {
  if (skip(rel)) continue;
  let content;
  try {
    content = readFileSync(path.join(root, rel), "utf8");
  } catch {
    continue;
  }
  if (content.includes(NUL)) continue; // binary blob
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    for (const c of checks) {
      if (c.test(lines[i])) {
        findings.push({ file: rel, line: i + 1, kind: c.name });
      }
    }
  }
}

if (findings.length > 0) {
  console.error(`secret-scan FAILED: ${findings.length} potential secret(s) found:\n`);
  for (const f of findings) {
    console.error(`  ${f.file}:${f.line}  [${f.kind}]`);
  }
  console.error(
    "\nRemove the secret (rotate it if it was ever real), or if this is a false " +
      "positive, adjust portal-v2/scripts/ci/secret-scan.mjs.",
  );
  process.exit(1);
}

console.log(`secret-scan OK: clean (${listed.length} tracked/untracked files considered).`);
