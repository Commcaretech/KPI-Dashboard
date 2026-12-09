import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { scryptSync } from "node:crypto";
import postgres from "postgres";

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error("Set TEST_DATABASE_URL to a fresh, disposable PostgreSQL database.");
const db = postgres(url,{max:1,prepare:false});
try {
  const [schema] = await db`SELECT count(*)::int AS tables FROM pg_tables WHERE schemaname = 'public'`;
  if (schema.tables) throw new Error("The test database must have an empty public schema.");
  const migration = await readFile(new URL("../db/001_initial.sql",import.meta.url),"utf8");
  await db.begin(tx => tx.unsafe(migration));
  const salt = "local-browser-test";
  const password = "Local Browser Test 2026";
  const hash = salt + ":" + scryptSync(password,salt,64).toString("hex");
  for (const [name,role] of [["test-admin","admin"],["test-viewer","viewer"]]) {
    await db`INSERT INTO accounts VALUES (${name},${hash},${role},ARRAY['april'])`;
  }
} finally { await db.end(); }

const port = process.env.AAC_TEST_PORT || "3101";
const child = spawn(process.execPath, ["node_modules/next/dist/bin/next","dev","--port",port,"--hostname","127.0.0.1"], {
  env:{...process.env,DATABASE_URL:url,AAC_NEXT_DIST_DIR:".next-db"}, stdio:"inherit",
});
child.on("exit",code => process.exit(code ?? 0));
process.on("SIGINT",() => { if (child.exitCode === null) child.kill(); });
