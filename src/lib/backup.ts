import { spawn } from "node:child_process";
import { existsSync, mkdirSync, accessSync, constants } from "node:fs";
import { readdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { pool } from "../../db";
import { clearSchemaCache } from "@/lib/schema-compat";

/** Setup scripts, in the order they must run (all safe to re-run). */
const SETUP_SQL_ORDER = [
  "init",
  "accounts-init",
  "budget-init",
  "categories-init",
  "category-groups-init",
  "transfers-init",
  "scheduled-bills-init",
  "scheduled-bills-account-init",
  "account-types-init",
  "loan-details-init",
  "income-sources-init",
];

const KEEP_BACKUPS = 20;

export interface StoredBackup {
  name: string;
  size: number;
  createdAt: string;
  kind: "backup" | "pre-restore";
}

/* ---------- where things live ---------- */

function isWritable(dir: string) {
  try {
    accessSync(dir, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

/** .deb install: /var/lib/accountz/backups. Developer setup: ./backups */
export function getBackupDir(): string {
  const dir =
    process.env.ACCOUNTZ_BACKUP_DIR ||
    (isWritable("/var/lib/accountz")
      ? "/var/lib/accountz/backups"
      : path.join(process.cwd(), "backups"));
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

function getSetupSqlFiles(): string[] {
  const packaged = path.join(process.cwd(), "sql");
  const base = existsSync(path.join(packaged, "ORDER")) ? packaged : process.cwd();
  return SETUP_SQL_ORDER.map((name) => path.join(base, `${name}.sql`)).filter((f) =>
    existsSync(f)
  );
}

/* ---------- running pg_dump / psql ---------- */

/** Connection settings as PG* variables, so the password never appears in a process list. */
function pgEnv(): NodeJS.ProcessEnv {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error("DATABASE_URL is not set.");
  const url = new URL(raw);
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PGHOST: url.hostname || "localhost",
    PGPORT: url.port || "5432",
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: decodeURIComponent(url.pathname.replace(/^\//, "")),
  };
  const sslmode = url.searchParams.get("sslmode");
  if (sslmode) env.PGSSLMODE = sslmode;
  return env;
}

function run(
  command: string,
  args: string[],
  input?: string
): Promise<{ stdout: Buffer; stderr: string; code: number }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env: pgEnv() });
    const out: Buffer[] = [];
    let err = "";
    child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => (err += chunk.toString()));
    child.on("error", (error: NodeJS.ErrnoException) =>
      reject(
        error.code === "ENOENT"
          ? new Error(`${command} is not installed. Install it with: sudo apt install postgresql-client`)
          : error
      )
    );
    child.on("close", (code) => resolve({ stdout: Buffer.concat(out), stderr: err, code: code ?? 1 }));
    if (input !== undefined) child.stdin.end(input);
    else child.stdin.end();
  });
}

async function dumpDatabase(): Promise<Buffer> {
  const { stdout, stderr, code } = await run("pg_dump", ["--no-owner", "--no-privileges"]);
  if (code !== 0) throw new Error(`Backup failed: ${stderr.trim() || `pg_dump exited with ${code}`}`);
  return stdout;
}

/* ---------- stored backups ---------- */

function timestamp() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(
    d.getMinutes()
  )}${p(d.getSeconds())}`;
}

async function pruneBackups(dir: string) {
  const files = (await listBackups()).slice(KEEP_BACKUPS);
  await Promise.all(files.map((f) => unlink(path.join(dir, f.name)).catch(() => {})));
}

/** Makes a backup, keeps a copy on this computer, and returns it. */
export async function createBackup(
  kind: StoredBackup["kind"] = "backup"
): Promise<{ name: string; content: Buffer }> {
  const content = await dumpDatabase();
  const dir = getBackupDir();
  const name = `accountz-${kind}-${timestamp()}.sql`;
  await writeFile(path.join(dir, name), content, { mode: 0o600 });
  await pruneBackups(dir);
  return { name, content };
}

export async function listBackups(): Promise<StoredBackup[]> {
  const dir = getBackupDir();
  const names = (await readdir(dir)).filter((n) => /^accountz-[\w-]+\.sql$/.test(n));
  const items = await Promise.all(
    names.map(async (name) => {
      const info = await stat(path.join(dir, name));
      return {
        name,
        size: info.size,
        createdAt: info.mtime.toISOString(),
        kind: name.startsWith("accountz-pre-restore-") ? "pre-restore" : "backup",
      } satisfies StoredBackup;
    })
  );
  return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Only plain file names inside the backup folder. */
export async function readStoredBackup(name: string): Promise<Buffer> {
  if (!/^accountz-[\w-]+\.sql$/.test(name)) throw new Error("Invalid backup name.");
  return readFile(path.join(getBackupDir(), name));
}

/* ---------- restore ---------- */

function looksLikeBackup(sql: string) {
  return (
    sql.includes("PostgreSQL database dump") &&
    /^CREATE TABLE (public\.)?transactions \(/m.test(sql)
  );
}

// Harmless messages when loading a dump made by another PostgreSQL version
// or another database user.
const HARMLESS = [
  /transaction_timeout/,
  /already exists/,
  /must be owner of (extension|schema)/,
  /^\s*$/,
];

async function loadSql(sql: string): Promise<string[]> {
  const script = `DROP SCHEMA IF EXISTS public CASCADE;\nCREATE SCHEMA public;\n${sql}`;
  const { stderr } = await run("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=0", "-f", "-"], script);
  return stderr
    .split("\n")
    .filter((line) => line.includes("ERROR:"))
    .filter((line) => !HARMLESS.some((re) => re.test(line)));
}

async function runSetupScripts() {
  for (const file of getSetupSqlFiles()) {
    const { stderr, code } = await run("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-f", file]);
    if (code !== 0) throw new Error(`Updating tables failed (${path.basename(file)}): ${stderr.trim()}`);
  }
}

async function countTransactions(): Promise<number> {
  const result = await pool.query("SELECT COUNT(*)::int AS n FROM transactions");
  return result.rows[0].n as number;
}

export interface RestoreResult {
  transactions: number;
  safetyCopy: string;
  warnings: string[];
}

/**
 * Replaces all data with the backup. A safety copy of the current data is
 * saved first; if the restore fails, the current data is put back.
 */
export async function restoreBackup(sql: string): Promise<RestoreResult> {
  if (!looksLikeBackup(sql)) {
    throw new Error("This file is not an Accountz backup (.sql made by pg_dump).");
  }

  const safety = await createBackup("pre-restore");

  try {
    const warnings = await loadSql(sql);
    // The backup itself must have created the main table; otherwise it was
    // empty or broken, and the setup scripts would hide that.
    const check = await pool.query(
      "SELECT to_regclass('public.transactions') IS NOT NULL AS ok"
    );
    if (!check.rows[0]?.ok) {
      throw new Error(
        warnings.length ? warnings.slice(0, 3).join(" ") : "The backup file contains no data."
      );
    }
    await runSetupScripts();
    clearSchemaCache();
    const transactions = await countTransactions();
    return { transactions, safetyCopy: safety.name, warnings };
  } catch (error) {
    // Put the previous data back
    try {
      await loadSql(safety.content.toString("utf8"));
      await runSetupScripts();
    } finally {
      clearSchemaCache();
    }
    throw new Error(
      `Restore failed, your previous data was put back. ${
        error instanceof Error ? error.message : ""
      }`.trim()
    );
  }
}
