import { sql } from "./db";
import type { Dataset, Project } from "./model";

function safeDeleteError(error: unknown): never {
  if (error && typeof error === "object" && "code" in error && error.code === "23503") {
    throw new Error("Linked records exist. Delete the dependent records or their import runs first.");
  }
  throw error;
}

export async function deleteRecord(project: Project, kind: Dataset, id: string, revision: number, actor: string) {
  if (!sql) throw new Error("Database unavailable.");
  if (kind === "prediction") throw new Error("Original predictions cannot be deleted individually. Roll back the source import to remove an erroneous batch.");
  try {
    return await sql.begin(async tx => {
      await tx`SELECT id FROM projects WHERE id = ${project} FOR UPDATE`;
      const deleted = kind === "registry"
        ? await tx`DELETE FROM seniors s WHERE project = ${project} AND member_id = ${id} AND revision = ${revision} RETURNING to_jsonb(s) AS previous`
        : await tx`DELETE FROM project_records r WHERE project = ${project} AND kind = ${kind} AND id = ${id} AND revision = ${revision} RETURNING to_jsonb(r) AS previous`;
      if (!deleted.length) throw new Error("The record changed or was already deleted. Reload the list.");
      await tx`INSERT INTO audit_log (project, actor, action, kind, record_id, previous)
        VALUES (${project}, ${actor}, 'delete', ${kind}, ${id}, ${tx.json(deleted[0].previous)})`;
    });
  } catch (error) { safeDeleteError(error); }
}

export async function deleteImportRun(project: Project, id: string, actor: string) {
  if (!sql) throw new Error("Database unavailable.");
  if (!/^[1-9]\d{0,17}$/.test(id)) throw new Error("Choose a valid import run.");
  try {
    return await sql.begin(async tx => {
      await tx`SELECT id FROM projects WHERE id = ${project} FOR UPDATE`;
      const [run] = await tx`SELECT dataset, filename, rollback_supported, deleted_at FROM import_history WHERE project = ${project} AND id = ${id}`;
      if (!run || run.deleted_at) throw new Error("The import run could not be found or was already deleted.");
      if (!run.rollback_supported) throw new Error("This older import has no row provenance. Review and delete its records individually.");
      const records = await tx`DELETE FROM project_records WHERE project = ${project} AND import_id = ${id}`;
      const seniors = await tx`DELETE FROM seniors WHERE project = ${project} AND import_id = ${id}`;
      const exports = project === "lharmoni" ? await tx`DELETE FROM lharmoni_attendance_exports WHERE import_id = ${id} RETURNING jsonb_array_length(source_rows) AS rows` : [];
      const rows = records.count + seniors.count + Number(exports[0]?.rows ?? 0);
      await tx`UPDATE import_history SET deleted_at = now() WHERE project = ${project} AND id = ${id}`;
      await tx`INSERT INTO audit_log (project, actor, action, kind, record_id, previous)
        VALUES (${project}, ${actor}, 'delete-import', ${run.dataset}, ${id}, ${tx.json({ filename: run.filename, rows })})`;
      return { rows };
    });
  } catch (error) { safeDeleteError(error); }
}
