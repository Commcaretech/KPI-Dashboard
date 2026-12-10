import { readFile } from "node:fs/promises";
import postgres from "postgres";
for (const path of [".env.local", ".env"]) {
  try { process.loadEnvFile(path); } catch (error) { if (error.code !== "ENOENT") throw error; }
}
const url = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;
if (!url) throw new Error("Set DATABASE_URL before running migrations.");
const sql = postgres(url, { max: 1, prepare: false });
try {
  for (const filename of ["001_initial.sql", "002_lharmoni_attendance.sql", "003_import_provenance.sql"]) {
    const migration = await readFile(new URL("../db/" + filename, import.meta.url), "utf8");
    await sql.begin(tx => tx.unsafe(migration));
    console.log("Applied db/" + filename);
  }
} finally { await sql.end(); }
