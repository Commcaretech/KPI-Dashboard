import { Activity, CircleAlert, LockKeyhole } from "lucide-react";
import { getAccess } from "@/lib/auth";
import { getDashboard, localPreview, sql } from "@/lib/db";
import { Workspace } from "@/components/workspace";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{error?: string}> }) {
  const access = await getAccess();
  if (access) {
    const initial = await getDashboard(access.projects[0], {});
    return <Workspace initial={initial} access={access} preview={localPreview}/>;
  }
  const query = await searchParams;
  return <main className="login"><section className="login-card">
    <div className="brand-icon"><Activity size={22}/></div>
    <span className="eyebrow">Tzu Chi Singapore</span>
    <h1>AAC Project Outcomes Dashboard</h1>
    {sql ? <form action="/api/signin" method="post" className="form-grid">
      <label>Username<input name="username" required maxLength={80} autoComplete="username"/></label>
      <label>Password<input name="password" type="password" required maxLength={200} autoComplete="current-password"/></label>
      {query.error && <p className="error" role="alert"><CircleAlert size={15}/> Sign-in failed. Check your credentials or try again later.</p>}
      <button className="button primary" type="submit"><LockKeyhole size={15}/> Sign in</button>
    </form> : <p className="error"><CircleAlert size={17}/> Database connection required. Configure DATABASE_URL and apply the migration.</p>}
  </section></main>;
}
