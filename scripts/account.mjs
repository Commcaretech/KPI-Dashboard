import { randomBytes, scryptSync } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import postgres from "postgres";
for (const path of [".env.local", ".env"]) {
  try { process.loadEnvFile(path); } catch (error) { if (error.code !== "ENOENT") throw error; }
}
const [username, role, scope] = process.argv.slice(2);
if (!username || !/^[a-z0-9_.@-]{3,80}$/.test(username) || !["admin","staff","viewer"].includes(role) ||
  !scope || scope.split(",").some(project => !["april","lharmoni"].includes(project))) {
  throw new Error("Usage: npm run account -- username admin|staff|viewer april,lharmoni");
}
const url = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;
if (!url) throw new Error("Set DATABASE_URL before managing accounts.");
const io = createInterface({ input: process.stdin, output: new Writable({ write(_chunk,_encoding,done) { done(); } }), terminal: !!process.stdin.isTTY });
process.stdout.write("Password (hidden): ");
let password;
try { password = await io.question(""); } finally { io.close(); process.stdout.write("\n"); }
if (password.length < 14 || password.length > 200) throw new Error("Use 14–200 characters.");
const salt = randomBytes(16).toString("hex");
const hash = salt + ":" + scryptSync(password, salt, 64).toString("hex");
const sql = postgres(url, { max: 1, prepare: false });
try {
  await sql.begin(async tx => {
    await tx`INSERT INTO accounts (username, password_hash, role, projects) VALUES (${username}, ${hash}, ${role}, ${scope.split(",")})
      ON CONFLICT (username) DO UPDATE SET password_hash = excluded.password_hash, role = excluded.role, projects = excluded.projects`;
    await tx`DELETE FROM sessions WHERE username = ${username}`;
  });
  console.log("Account saved and previous sessions revoked.");
} finally { await sql.end(); }
