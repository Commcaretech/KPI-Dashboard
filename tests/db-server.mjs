import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import postgres from "postgres";

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error("Set TEST_DATABASE_URL to a fresh, disposable PostgreSQL database.");
const db = postgres(url,{max:1,prepare:false});
try {
  const [schema] = await db`SELECT count(*)::int AS tables FROM pg_tables WHERE schemaname = 'public'`;
  if (schema.tables) throw new Error("The test database must have an empty public schema.");
  for (const filename of ["001_initial.sql", "002_lharmoni_attendance.sql", "003_import_provenance.sql"]) {
    const migration = await readFile(new URL("../db/" + filename,import.meta.url),"utf8");
    await db.begin(tx => tx.unsafe(migration));
  }
} finally { await db.end(); }

const port = process.env.AAC_TEST_PORT || "3101";
const child = spawn(process.execPath, ["node_modules/next/dist/bin/next","dev","--port",port,"--hostname","127.0.0.1"], {
  env:{...process.env,DATABASE_URL:url,AAC_PRIVATE_WORKSPACE:"1",AAC_NEXT_DIST_DIR:".next-db"}, stdio:"inherit",
});
child.on("exit",code => process.exit(code ?? 0));
process.on("SIGINT",() => { if (child.exitCode === null) child.kill(); });
