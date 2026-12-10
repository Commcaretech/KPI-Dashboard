import { createHash } from "node:crypto";
import { prepareAttendanceExport } from "./attendance-export";
import { sql } from "./db";
import { readSheet } from "./imports";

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
