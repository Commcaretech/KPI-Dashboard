import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { cookies } from "next/headers";
import { localPreview, sql } from "./db";
import type { Access } from "./model";

const cookie = "aac_session";
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const derive = promisify(scrypt);
export async function getAccess(): Promise<Access | null> {
  if (!sql) return localPreview ? { username: "Local preview", role: "viewer", projects: ["april","lharmoni"] } : null;
  const token = (await cookies()).get(cookie)?.value;
  if (!token) return null;
  const [account] = await sql<Access[]>`
    SELECT a.username, a.role, a.projects FROM sessions s JOIN accounts a USING (username)
    WHERE s.token_hash = ${hash(token)} AND s.expires > now()`;
  return account ?? null;
}
export async function signIn(username: string, password: string) {
  if (!sql || !/^[a-z0-9_.@-]{3,80}$/.test(username) || password.length < 1 || password.length > 200) return false;
  const [counter] = await sql<{ attempts: number }[]>`
    INSERT INTO login_attempts VALUES (${hash(username)}, 1, now() + interval '15 minutes')
    ON CONFLICT (subject) DO UPDATE SET
      attempts = CASE WHEN login_attempts.expires <= now() THEN 1 ELSE least(login_attempts.attempts + 1, 1000) END,
      expires = CASE WHEN login_attempts.expires <= now() THEN excluded.expires ELSE login_attempts.expires END
    RETURNING attempts`;
  if (counter.attempts > 10) return false;
  const [account] = await sql<{ password_hash: string }[]>`SELECT password_hash FROM accounts WHERE username = ${username}`;
  const [salt, expected] = (account?.password_hash ?? ("0".repeat(32) + ":" + "0".repeat(128))).split(":");
  const actual = await derive(password, salt, 64) as Buffer;
  if (!timingSafeEqual(actual, Buffer.from(expected, "hex")) || !account) return false;
  const token = randomBytes(32).toString("hex");
  await sql.begin(async tx => {
    await tx`DELETE FROM sessions WHERE expires <= now()`;
    await tx`DELETE FROM login_attempts WHERE expires <= now() OR subject = ${hash(username)}`;
    await tx`INSERT INTO sessions VALUES (${hash(token)}, ${username}, now() + interval '8 hours')`;
  });
  const jar = await cookies();
  jar.set(cookie, token, { httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 28800 });
  return true;
}
export async function signOut() {
  const jar = await cookies();
  const token = jar.get(cookie)?.value;
  if (token && sql) await sql`DELETE FROM sessions WHERE token_hash = ${hash(token)}`;
  jar.delete(cookie);
}

