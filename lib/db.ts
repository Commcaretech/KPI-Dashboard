import postgres from "postgres";
import { unstable_cache, revalidateTag } from "next/cache";
import { calculate } from "./analytics";
import type { AttendanceExportSummary, SavedAttendanceExport } from "./attendance-export";
import { defaultMethodology, isDate, todaySingapore, type Dataset, type Methodology, type Project, type Row, type Scope } from "./model";

const url = process.env.DATABASE_URL;
export const sql = url ? postgres(url, { max: 5, prepare: false, idle_timeout: 20, connect_timeout: 10 }) : null;
/** WARNING — single-page dashboard, per Bond 10 Dec 2026: there is no
 *  public/private split and no login. Staff tools are available to anyone
 *  who can open the URL whenever a database is configured. The old
 *  AAC_PRIVATE_WORKSPACE=1 gate (privateWorkspaceEnabled) was removed on
 *  purpose; do not re-add it silently, and do not treat this deployment as
 *  access-controlled unless hosting/network controls are added separately. */
export const staffToolsEnabled = Boolean(url);

export function scopeFrom(params: URLSearchParams): Scope {
  const scope: Scope = {};
  for (const key of ["from","to","centre","cohort"] as const) {
    const value = params.get(key);
    if (value && value.length <= 120 && (!(key === "from" || key === "to") || isDate(value))) scope[key] = value;
  }
  if (scope.from && scope.to && scope.from > scope.to) throw new Error("The start date must precede the end date.");
  return scope;
}

export async function getMethods(project: Project): Promise<Methodology> {
  if (!sql) return defaultMethodology;
  const [row] = await sql<{ settings: Methodology; version: number; effective_date: string }[]>`
    SELECT settings, version, effective_date::text FROM kpi_settings WHERE project = ${project}
      AND effective_date <= ${todaySingapore()} ORDER BY effective_date DESC, version DESC LIMIT 1`;
  if (!row) return defaultMethodology;
  // Settings saved before targets were versioned have no targets object; keep the defaults for those.
  return { ...defaultMethodology, ...row.settings, targets: { ...defaultMethodology.targets, ...(row.settings.targets ?? {}) },
    version: row.version, effectiveDate: row.effective_date };
}

async function buildDashboard(project: Project, scope: Scope, date: string) {
  if (!sql) return { ...calculate(project, [], scope), imports: null, lastUpdate: null, attendanceExport: null };
  const [rows, methods, [imports], attendanceExport] = await Promise.all([
    sql<Row[]>`
      SELECT id, member_id AS "memberId", record_date::text AS date, kind, data AS values
      FROM project_records WHERE project = ${project}
      UNION ALL
      SELECT member_id, member_id, to_char(created_at AT TIME ZONE 'Asia/Singapore', 'YYYY-MM-DD'), 'registry',
        jsonb_build_object('centre',centre) FROM seniors WHERE project = ${project}`,
    getMethods(project),
    sql<{ last: string | null; updated: string | null; duplicates: number; missing: number; invalid: number }[]>`
      SELECT max(imported_at) FILTER (WHERE saved > 0)::text AS last, coalesce(sum(duplicates),0)::int AS duplicates,
        coalesce(sum(missing_ids),0)::int AS missing, coalesce(sum(invalid_scores),0)::int AS invalid,
        greatest(max(imported_at) FILTER (WHERE saved > 0),
          (SELECT max(created_at) FROM audit_log WHERE project = ${project} AND action IN ('create','update','delete','delete-import')),
          (SELECT max(created_at) FROM kpi_settings WHERE project = ${project}))::text AS updated
      FROM import_history WHERE project = ${project} AND deleted_at IS NULL`,
    project === "lharmoni" ? latestAttendanceExport() : null,
  ]);
  return { ...calculate(project, rows, scope, methods, date), imports, lastUpdate: imports?.updated ?? null, attendanceExport };
}
async function latestAttendanceExport(): Promise<SavedAttendanceExport | null> {
  if (!sql) return null;
  try {
    const [row] = await sql<{ summary: AttendanceExportSummary; importedAt: string }[]>`
      SELECT summary, imported_at::text AS "importedAt" FROM lharmoni_attendance_exports ORDER BY imported_at DESC, id DESC LIMIT 1`;
    return row ? { ...row.summary, importedAt: row.importedAt } : null;
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "42P01") return null;
    throw error;
  }
}
export type DashboardData = Awaited<ReturnType<typeof buildDashboard>>;
export function getDashboard(project: Project, scope: Scope) {
  return unstable_cache(buildDashboard, ["dashboard", project], { tags: ["dashboard-" + project], revalidate: 300 })(project, scope, todaySingapore());
}
export function invalidate(project: Project) { revalidateTag("dashboard-" + project, { expire: 0 }); }
export function isDataset(value: string): value is Dataset {
  return ["registry","assessment","study","onboarding","prediction","validation","usage","participation"].includes(value);
}

