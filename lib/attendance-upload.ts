import { createHash } from "node:crypto";
import { centresFromRows, prepareAttendanceExport } from "./attendance-export";
import { sql } from "./db";
import { readSheet } from "./imports";

/** Fix the centre breakdown on attendance exports imported before the
 *  centre mapping landed (PR #1, 10 Dec 2026). Exports imported under the
 *  old code stored no `centres` in their summary, so the dashboard showed
 *  no centre breakdown even though every source row carries its centre in
 *  column 8. This recomputes `centres` from the stored source rows — no
 *  re-upload, no invented values, and the import history is untouched.
 *  A member attending at both centres counts in both centres' totals.
 *  It does NOT populate the registry or the centre filter: those read
 *  `seniors` rows, which only a registry import (or manual entry) creates.
 *  Returns how many exports were examined and how many were corrected. */
export async function backfillAttendanceExportCentres(actor: string) {
  if (!sql) throw new Error("Database unavailable.");
  try {
    const rows = await sql<{ id: string; summary: Record<string, unknown>; source_rows: string[][] }[]>`
      SELECT id, summary, source_rows FROM lharmoni_attendance_exports`;
    let updated = 0;
    const centres: { centre: string; entries: number; members: number }[] = [];
    await sql.begin(async tx => {
      for (const row of rows) {
        const computed = centresFromRows(row.source_rows ?? []);
        const existing = (row.summary?.centres ?? null) as { centre: string; entries: number; members: number }[] | null;
        if (existing && JSON.stringify(existing) === JSON.stringify(computed)) continue;
        await tx`UPDATE lharmoni_attendance_exports
          SET summary = ${tx.json({ ...row.summary, centres: computed })}
          WHERE id = ${row.id}`;
        updated++;
        for (const entry of computed) {
          const found = centres.find(c => c.centre === entry.centre);
          if (found) { found.entries += entry.entries; found.members += entry.members; }
          else centres.push({ ...entry });
        }
      }
      if (updated) await tx`INSERT INTO audit_log (project,actor,action,kind,record_id,previous)
        VALUES ('lharmoni',${actor},'backfill','attendance-export','centres',${tx.json({ updated })})`;
    });
    return { exports: rows.length, updated, centres: centres.sort((a, b) => a.centre.localeCompare(b.centre)) };
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "42P01") {
      throw new Error("Run the database migration to enable L’Harmoni attendance uploads.");
    }
    throw error;
  }
}

export async function uploadAttendanceExport(file: File, actor: string, token: string | undefined, dateRange?: { from?: string; to?: string }) {
  if (!sql) throw new Error("Database unavailable.");
  const { headers, rows } = await readSheet(file, 25_000);
  const { sourceRows, summary } = prepareAttendanceExport(headers, rows, dateRange);
  // The token covers the source rows AND the supplied date range, so changing
  // the range after preview invalidates the confirm. The range is a label
  // for the whole export — it is never turned into per-row session dates.
  const id = createHash("sha256").update(JSON.stringify({ sourceRows, dateFrom: summary.dateFrom, dateTo: summary.dateTo })).digest("hex");
  if (token === undefined) {
    const [existing] = await sql`SELECT id FROM lharmoni_attendance_exports WHERE id = ${id}`;
    return { ...summary, token: id, sample: sourceRows.slice(0, 8), duplicate: Boolean(existing) };
  }
  if (token !== id) throw new Error("The file changed. Preview it again before importing.");
  const filename = file.name.slice(0, 180);
  return await sql.begin(async tx => {
    await tx`SELECT id FROM projects WHERE id = 'lharmoni' FOR UPDATE`;
    const saved = await tx`INSERT INTO lharmoni_attendance_exports (id, filename, summary, source_rows)
      VALUES (${id}, ${filename}, ${tx.json(summary)}, ${tx.json(sourceRows)}) ON CONFLICT DO NOTHING RETURNING id`;
    if (!saved.length) return { duplicate: true };
    const [run] = await tx<{ id: string }[]>`INSERT INTO import_history (project,dataset,filename,actor,saved,failed,duplicates,missing_ids,invalid_scores,rollback_supported)
      VALUES ('lharmoni','attendance-export',${filename},${actor},${summary.rows},0,0,${summary.missingMemberIds},0,true) RETURNING id::text`;
    await tx`UPDATE lharmoni_attendance_exports SET import_id = ${run.id} WHERE id = ${id}`;
    return { duplicate: false };
  });
}
