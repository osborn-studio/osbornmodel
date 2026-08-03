#!/usr/bin/env tsx
/** Read-only RM-3B production role, RLS, privilege, extension and TLS gate. */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import pg from "pg";
import { canonicalJson } from "../rm2/inventory";

const PROJECT_REF = "xwawomhbenqjexuqiniv";
const HOST = "aws-0-ap-southeast-1.pooler.supabase.com";
const MIGRATOR_USER = `osbornmodel_migrator.${PROJECT_REF}`;
const TABLES = ["jobs", "sections", "reports", "fresh_data_runs", "corpus_docs", "job_queue"] as const;
const OUT = resolve("../docs/evidence/rm3/2026-08-03-supabase-security-gate.json");

function safeError(error: unknown): string {
  return ((error as { message?: string }).message ?? String(error))
    .split("\n", 1)[0]!
    .replace(/postgres(?:ql)?:\/\/\S+/gi, "[database-url-redacted]");
}

async function main(): Promise<void> {
  const passwordPath = process.env.RM3_SECURITY_PASSWORD_PATH;
  const caPath = process.env.RM3_SECURITY_CA_PATH;
  if (!passwordPath || !caPath) throw new Error("RM3_SECURITY_PASSWORD_PATH and RM3_SECURITY_CA_PATH are required");
  const password = readFileSync(passwordPath, "utf8").trim();
  if (!password) throw new Error("migrator password file is empty");
  const connectionString = `postgresql://${encodeURIComponent(MIGRATOR_USER)}:${encodeURIComponent(password)}@${HOST}:5432/postgres`;
  const pool = new pg.Pool({
    connectionString,
    max: 1,
    application_name: "osbornmodel-rm3b-security-gate",
    ssl: { ca: readFileSync(caPath, "utf8"), rejectUnauthorized: true },
  });
  pool.on("error", () => undefined);
  const client = await pool.connect();
  try {
    const stream = (client as unknown as {
      connection?: { stream?: { authorized?: boolean; authorizationError?: Error | string; getProtocol?: () => string | null; encrypted?: boolean } };
    }).connection?.stream;
    const clientTls = {
      encrypted: stream?.encrypted === true,
      authorized: stream?.authorized === true,
      authorizationError: stream?.authorizationError ? String(stream.authorizationError).split("\n", 1)[0] : null,
      protocol: stream?.getProtocol?.() ?? null,
    };
    const plaintextClient = new pg.Client({
      connectionString,
      application_name: "osbornmodel-rm3b-plaintext-rejection-probe",
      connectionTimeoutMillis: 10_000,
      ssl: false,
    });
    let plaintextRejection = { rejected: false, reason: "connection unexpectedly succeeded" };
    try {
      await plaintextClient.connect();
    } catch (error) {
      const reason = safeError(error);
      plaintextRejection = { rejected: /ssl.*required/i.test(reason), reason };
    } finally {
      await plaintextClient.end().catch(() => undefined);
    }
    const identity = (await client.query<{
      current_user: string; database: string; server_side_ssl: boolean;
    }>(`SELECT current_user,current_database() AS database,
               coalesce((SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()),false) AS server_side_ssl`)).rows[0]!;
    const roles = (await client.query<{
      rolname: string; rolsuper: boolean; rolcreatedb: boolean; rolcreaterole: boolean;
      rolreplication: boolean; rolbypassrls: boolean; rolconnlimit: number;
    }>(`SELECT rolname,rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls,rolconnlimit
        FROM pg_roles WHERE rolname=ANY($1::text[]) ORDER BY rolname`,
      [["osbornmodel_runtime", "osbornmodel_migrator"]],
    )).rows;
    const tables = (await client.query<{
      table: string; rls: boolean; force_rls: boolean; owner: string;
    }>(`SELECT c.relname AS table,c.relrowsecurity AS rls,c.relforcerowsecurity AS force_rls,
               pg_get_userbyid(c.relowner) AS owner
        FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='research' AND c.relkind='r' AND c.relname=ANY($1::text[])
        ORDER BY c.relname`, [[...TABLES]])).rows;
    const policies = (await client.query<{ table: string; policy: string; roles: string[] }>(
      `SELECT tablename AS table,policyname AS policy,roles::text[] AS roles
       FROM pg_policies WHERE schemaname='research' ORDER BY tablename,policyname`,
    )).rows;
    const extensions = (await client.query<{ name: string; version: string; schema: string }>(
      `SELECT e.extname AS name,e.extversion AS version,n.nspname AS schema
       FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace WHERE e.extname='pg_trgm'`,
    )).rows;
    const privilegeRows = (await client.query<{
      role: string; table: string; schema_usage: boolean; select_priv: boolean; insert_priv: boolean;
      update_priv: boolean; delete_priv: boolean;
    }>(`SELECT role_name AS role,table_name AS table,
          has_schema_privilege(role_name,'research','USAGE') AS schema_usage,
          has_table_privilege(role_name,'research.' || table_name,'SELECT') AS select_priv,
          has_table_privilege(role_name,'research.' || table_name,'INSERT') AS insert_priv,
          has_table_privilege(role_name,'research.' || table_name,'UPDATE') AS update_priv,
          has_table_privilege(role_name,'research.' || table_name,'DELETE') AS delete_priv
        FROM unnest($1::text[]) role_name CROSS JOIN unnest($2::text[]) table_name
        ORDER BY role_name,table_name`,
      [["anon", "authenticated", "osbornmodel_runtime"], [...TABLES]],
    )).rows;

    const roleByName = new Map(roles.map((role) => [role.rolname, role]));
    const noPower = (name: string, limit: number) => {
      const role = roleByName.get(name);
      return Boolean(role) && !role!.rolsuper && !role!.rolcreatedb && !role!.rolcreaterole &&
        !role!.rolreplication && !role!.rolbypassrls && role!.rolconnlimit === limit;
    };
    const denied = privilegeRows.filter((row) => row.role !== "osbornmodel_runtime")
      .every((row) => !row.schema_usage && !row.select_priv && !row.insert_priv && !row.update_priv && !row.delete_priv);
    const runtimeAllowed = privilegeRows.filter((row) => row.role === "osbornmodel_runtime")
      .every((row) => row.schema_usage && row.select_priv && row.insert_priv && row.update_priv && row.delete_priv);
    const passed = identity.current_user === "osbornmodel_migrator" && clientTls.encrypted && clientTls.authorized &&
      plaintextRejection.rejected &&
      noPower("osbornmodel_runtime", 20) && noPower("osbornmodel_migrator", 2) &&
      tables.length === TABLES.length && tables.every((table) => table.rls && table.owner === "osbornmodel_migrator") &&
      policies.length === TABLES.length && policies.every((policy) =>
        policy.policy === "osbornmodel_runtime_full_access" && policy.roles.length === 1 && policy.roles[0] === "osbornmodel_runtime") &&
      extensions.length === 1 && extensions[0]!.schema === "extensions" && denied && runtimeAllowed;
    const report = {
      verdict: passed ? "PASS" : "FAIL",
      generatedAtUtc: new Date().toISOString(),
      target: { projectRef: PROJECT_REF, region: "ap-southeast-1", endpoint: "Supavisor session mode (5432)" },
      identity: { currentUser: identity.current_user, database: identity.database },
      tls: {
        clientToPooler: clientTls,
        plaintextConnection: plaintextRejection,
        rejectUnauthorized: true,
        serverSidePgStatSsl: identity.server_side_ssl,
        note: "Supavisor terminates the verified client TLS connection; pg_stat_ssl describes the pooler-to-Postgres hop.",
      },
      roles,
      tables,
      policies,
      extensions,
      privilegeMatrix: privilegeRows,
      assertions: {
        separateLeastPrivilegeRoles: noPower("osbornmodel_runtime", 20) && noPower("osbornmodel_migrator", 2),
        plaintextConnectionsRejected: plaintextRejection.rejected,
        allResearchTablesRls: tables.length === TABLES.length && tables.every((table) => table.rls),
        anonAndAuthenticatedDenied: denied,
        runtimeCrudAllowed: runtimeAllowed,
        runtimeOnlyPolicies: policies.length === TABLES.length && policies.every((policy) =>
          policy.roles.length === 1 && policy.roles[0] === "osbornmodel_runtime"),
        pgTrgmInstalledOutsidePublic: extensions.length === 1 && extensions[0]!.schema === "extensions",
      },
    };
    writeFileSync(OUT, `${canonicalJson(report)}\n`, { mode: 0o644 });
    process.stdout.write(`${canonicalJson({ verdict: report.verdict, assertions: report.assertions, evidence: OUT })}\n`);
    if (!passed) process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

void main().catch((error) => {
  console.error(safeError(error));
  process.exit(1);
});
