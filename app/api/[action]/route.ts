import { NextRequest, NextResponse } from "next/server";
import { backfillAttendanceExportCentres, uploadAttendanceExport } from "@/lib/attendance-upload";
import { deleteImportRun, deleteRecord } from "@/lib/delete-records";
import { getDashboard, getMethods, invalidate, isDataset, scopeFrom, sql, staffToolsEnabled } from "@/lib/db";
import { mapSheet, previewToken, readSheet, runImport, saveRecord } from "@/lib/imports";
import { canonicalCentre, centreNames, datasetNames, projectDatasets, todaySingapore, type Dataset, type ImportDataset, type Project, type Row } from "@/lib/model";
import { settingsSchema } from "@/lib/settings";

export const runtime = "nodejs";
const revision = process.env.VERCEL_GIT_COMMIT_SHA;
const headers = { "Cache-Control": "private, no-store", ...(revision && /^[a-f0-9]{40}$/i.test(revision) ? { "X-AAC-Revision": revision } : {}) };
const json = (value: unknown, status = 200) => NextResponse.json(value, { status, headers });
const denied = () => json({ error: "Access denied." }, 403);
const unknown = () => json({ error: "Unknown request." }, 404);
const workspaceActor = "Private workspace";
type Context = { params: Promise<{ action: string }> };
function projectFrom(req: NextRequest): Project | null {
  const project = req.nextUrl.searchParams.get("project");
  return project === "april" || project === "lharmoni" ? project : null;
}
function errorMessage(error: unknown) {
  return error instanceof Error && error.name === "Error" ? error.message : "The request could not be completed.";
}
function recordQuery(req: NextRequest, project: Project, kind: Dataset, limit: number, offset: number) {
  if (!sql) throw new Error("Database unavailable.");
  const scope = scopeFrom(req.nextUrl.searchParams);
  const member = req.nextUrl.searchParams.get("member")?.trim().slice(0,120) || null;
  const centre = scope.centre ?? null;
  const known = centre && canonicalCentre(centre);
  const centreAliases = known ? centreNames(known) : centre ? [centre.toLowerCase()] : [];
  const cohort = scope.cohort ?? null;
  const asOf = scope.to && scope.to < todaySingapore() ? scope.to : todaySingapore();
  const cohortFilter = sql`AND (${cohort}::text IS NULL OR ${cohort} = (
    SELECT CASE WHEN e.data->>'eligible' = 'true' THEN e.data->>'cohort' END
    FROM project_records e WHERE e.project = s.project AND e.member_id = s.member_id
      AND e.kind = 'study' AND e.record_date <= ${asOf}
    ORDER BY e.record_date DESC, e.id DESC LIMIT 1
  ))`;
  if (kind === "registry") return sql<Row[]>`
    SELECT member_id AS id, member_id AS "memberId", to_char(created_at AT TIME ZONE 'Asia/Singapore','YYYY-MM-DD') AS date,
      'registry' AS kind, jsonb_build_object('centre',centre) AS values, revision
    FROM seniors s WHERE project = ${project} AND (${member}::text IS NULL OR member_id = ${member})
      AND (${centre}::text IS NULL OR lower(btrim(centre)) = ANY(${centreAliases}::text[])) ${cohortFilter}
      AND (${scope.from ?? null}::date IS NULL OR (created_at AT TIME ZONE 'Asia/Singapore')::date >= ${scope.from ?? null}::date)
      AND (${scope.to ?? null}::date IS NULL OR (created_at AT TIME ZONE 'Asia/Singapore')::date <= ${scope.to ?? null}::date)
    ORDER BY member_id LIMIT ${limit} OFFSET ${offset}`;
  return sql<Row[]>`
    SELECT r.id, r.member_id AS "memberId", r.record_date::text AS date, r.kind, r.data AS values, r.revision
    FROM project_records r JOIN seniors s USING (project,member_id)
    WHERE r.project = ${project} AND r.kind = ${kind} AND (${member}::text IS NULL OR r.member_id = ${member})
      AND (${centre}::text IS NULL OR lower(btrim(s.centre)) = ANY(${centreAliases}::text[])) ${cohortFilter}
      AND (${scope.from ?? null}::date IS NULL OR r.record_date >= ${scope.from ?? null}::date)
      AND (${scope.to ?? null}::date IS NULL OR r.record_date <= ${scope.to ?? null}::date)
    ORDER BY r.record_date DESC,r.id DESC LIMIT ${limit} OFFSET ${offset}`;
}
const csvCell = (value: string | number | boolean) => {
  const text = String(value);
  return '"' + (/^\s*[=+\-@\t\r]/.test(text) ? "'" : "") + text.replaceAll('"','""') + '"';
};
export async function GET(req: NextRequest, context: Context) {
  const { action } = await context.params;
  if (!["dashboard", "history", "settings", "records", "record-export", "attendance-export"].includes(action)) return unknown();
  const project = projectFrom(req);
  if (!project) return json({ error: "Choose a valid project." }, 400);
  if (action === "dashboard") {
    let scope;
    try { scope = scopeFrom(req.nextUrl.searchParams); }
    catch (error) { return json({ error: errorMessage(error) }, 400); }
    return json(await getDashboard(project, scope));
  }
  if (!sql || !staffToolsEnabled) return denied();
  if (action === "attendance-export") {
    if (project !== "lharmoni") return unknown();
    const page = Math.max(0, Math.min(999, Math.floor(Number(req.nextUrl.searchParams.get("page")) || 0)));
    try {
      const [latest] = await sql<{ filename: string; importedAt: string; total: number; rows: string[][]; dateFrom: string | null; dateTo: string | null }[]>`
        SELECT filename, imported_at::text AS "importedAt", jsonb_array_length(source_rows) AS total,
          summary->>'dateFrom' AS "dateFrom", summary->>'dateTo' AS "dateTo",
          coalesce((SELECT jsonb_agg(item ORDER BY n) FROM (
            SELECT item, n FROM jsonb_array_elements(source_rows) WITH ORDINALITY AS records(item, n)
            ORDER BY n LIMIT 25 OFFSET ${page * 25}
          ) AS page_items), '[]') AS rows
        FROM (SELECT filename, imported_at, summary, source_rows FROM lharmoni_attendance_exports ORDER BY imported_at DESC, id DESC LIMIT 1) AS latest`;
      return json(latest ?? null);
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "42P01") {
        return json({ error: "Run the database migration to enable L’Harmoni attendance uploads." }, 503);
      }
      throw error;
    }
  }
  if (action === "history") {
    const rows = await sql`SELECT id::text, filename, dataset, imported_at, saved, failed, duplicates, rollback_supported, deleted_at
      FROM import_history WHERE project = ${project} ORDER BY imported_at DESC LIMIT 100`;
    return json(rows);
  }
  if (action === "settings") return json(await getMethods(project));
  const kind = req.nextUrl.searchParams.get("kind") || "assessment";
  if (!isDataset(kind) || !projectDatasets[project].includes(kind)) return json({ error: "Invalid dataset." }, 400);
  if (action === "records" || action === "record-export") {
    try { scopeFrom(req.nextUrl.searchParams); } catch (error) { return json({ error: errorMessage(error) }, 400); }
    const page = Math.max(0, Math.min(100_000, Number(req.nextUrl.searchParams.get("page")) || 0));
    if (action === "records") {
      const rows = await recordQuery(req, project, kind, 26, Math.floor(page) * 25);
      return json({ rows: rows.slice(0,25), more: rows.length > 25 });
    }
    const rows = await recordQuery(req, project, kind, 10001, 0);
    if (rows.length > 10000) return json({ error: "Narrow the filters to export at most 10,000 records." }, 400);
    const keys = [...new Set(rows.flatMap(row => Object.keys(row.values)))];
    const payload = [["Record ID","Member ID","Date", ...keys], ...rows.map(row =>
      [row.id,row.memberId,row.date,...keys.map(key => row.values[key] ?? "")])].map(row => row.map(csvCell).join(",")).join("\r\n");
    await sql`INSERT INTO audit_log (project,actor,action,kind,record_id) VALUES (${project},${workspaceActor},'export',${kind},${String(rows.length)})`;
    return new NextResponse(payload, { headers: { ...headers, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": "attachment; filename=filtered-records.csv" } });
  }
  return unknown();
}

export async function POST(req: NextRequest, context: Context) {
  const { action } = await context.params;
  if (!["settings", "record", "delete-record", "delete-import", "columns", "preview", "import", "attendance-export-preview", "attendance-export", "backfill-attendance-centres"].includes(action)) return unknown();
  if (!sql || !staffToolsEnabled) return denied();
  const origin = req.headers.get("origin");
  const fetchSite = req.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin") return denied();
  if (origin && origin !== "null") {
    const originHost = URL.canParse(origin) ? new URL(origin).host : "";
    if (!originHost || (originHost !== req.headers.get("host") && originHost !== req.nextUrl.host)) return denied();
  } else if (fetchSite !== "same-origin") return denied();
  const project = projectFrom(req);
  if (!project) return json({ error: "Choose a valid project." }, 400);
  try {
    if (action === "delete-record" || action === "delete-import") {
      const body = await req.json();
      if (typeof body?.id !== "string" || !body.id || body.id.length > 120) return json({ error: "Choose a valid record or import run." }, 400);
      if (action === "delete-import") {
        const result = await deleteImportRun(project, body.id, workspaceActor);
        invalidate(project);
        return json(result);
      }
      if (typeof body.kind !== "string" || !isDataset(body.kind) || !projectDatasets[project].includes(body.kind) ||
          !Number.isInteger(body.revision) || body.revision < 1) return json({ error: "Choose a valid record revision." }, 400);
      await deleteRecord(project, body.kind, body.id, body.revision, workspaceActor);
      invalidate(project);
      return json({ success: true });
    }
    if (action === "backfill-attendance-centres") {
      if (project !== "lharmoni") return unknown();
      const result = await backfillAttendanceExportCentres(workspaceActor);
      invalidate(project);
      return json(result);
    }
    if (action === "attendance-export-preview" || action === "attendance-export") {
      if (project !== "lharmoni") return unknown();
      const form = await req.formData();
      const file = form.get("file");
      if (!(file instanceof File)) return json({ error: "Choose an attendance workbook." }, 400);
      // The workbook has no dates: the user supplies the period it covers
      // once per file. It labels the export; it is never per-row session data.
      const dateRange = { from: String(form.get("dateFrom") ?? ""), to: String(form.get("dateTo") ?? "") };
      const result = await uploadAttendanceExport(file, workspaceActor, action === "attendance-export" ? String(form.get("token") ?? "") : undefined, dateRange);
      if (action === "attendance-export" && !result.duplicate) invalidate(project);
      return json(result);
    }
    if (action === "settings") {
      const body = await req.json();
      const settings = settingsSchema.parse(body);
      let version = 0;
      await sql.begin(async tx => {
        await tx`SELECT id FROM projects WHERE id = ${project} FOR UPDATE`;
        const [latest] = await tx<{version:number;effective_date:string}[]>`
          SELECT version,effective_date::text FROM kpi_settings WHERE project = ${project}
          ORDER BY effective_date DESC,version DESC LIMIT 1`;
        if (body.version !== (latest?.version ?? 0)) throw new Error("Methodology changed. Reload settings before saving.");
        if (latest && settings.effectiveDate < latest.effective_date) throw new Error("Use an effective date on or after the current version's effective date.");
        version = (latest?.version ?? 0) + 1;
        await tx`INSERT INTO kpi_settings (project,version,settings,effective_date,actor)
          VALUES (${project},${version},${tx.json(settings)},${settings.effectiveDate},${workspaceActor})`;
        // Definition/target approvals are funding decisions — audit-log them.
        await tx`INSERT INTO audit_log (project,actor,action,kind,record_id,previous)
          VALUES (${project},${workspaceActor},'settings','methodology',${"v" + version},${tx.json({ version, effectiveDate: settings.effectiveDate, approver: settings.approver, targets: settings.targets, healthTargetConfirmed: settings.healthTargetConfirmed } as Record<string, unknown>)})`;
      });
      invalidate(project);
      return json(await getMethods(project));
    }
    if (action === "record") {
      const body = await req.json();
      const dataset = body.dataset as ImportDataset;
      if (!projectDatasets[project].includes(dataset)) return json({ error: "Choose a valid dataset." }, 400);
      await saveRecord(project, dataset, body.fields, workspaceActor, body.edit);
      invalidate(project);
      return json({ success: true });
    }
    if (["columns","preview","import"].includes(action)) {
      const form = await req.formData();
      const file = form.get("file");
      const dataset = form.get("dataset") as ImportDataset;
      if (!(file instanceof File) || !projectDatasets[project].includes(dataset) || !(dataset in datasetNames)) return json({ error: "Choose a valid dataset and file." }, 400);
      const sheet = await readSheet(file);
      if (action === "columns") return json({ headers: sheet.headers.filter(Boolean), rows: sheet.rows.length });
      const raw = mapSheet(sheet,dataset,JSON.parse(String(form.get("mapping") || "{}")));
      const expected = action === "import" ? String(form.get("token") || "") : undefined;
      const report = await runImport(project,dataset,raw,workspaceActor,file.name,expected);
      if (action === "import") invalidate(project);
      const failed = report.rows.filter(row => row.status !== "ready").map(row => ({ line:row.line, status:row.status, errors:row.errors }));
      return json({ counts: report.counts, token: previewToken(report), sample: report.rows.slice(0,40), failed });
    }
    return unknown();
  } catch (error) {
    if (error && typeof error === "object" && "issues" in error && Array.isArray(error.issues)) {
      return json({ error: error.issues.map(issue => issue.message).join(" ") }, 400);
    }
    return json({ error: errorMessage(error) }, 400);
  }
}

