import { createHash } from "node:crypto";
import { readSheet as readWorkbookSheet } from "read-excel-file/node";
import { parse } from "csv-parse/sync";
import type postgres from "postgres";
import { columns, naturalKey, normalizeRecord } from "./columns";
import { sql } from "./db";
import { canonicalCentre, todaySingapore, type ImportDataset, type Project, type Row } from "./model";

const defaultMaxRows = 10_000;
export type Sheet = { headers: string[]; rows: string[][] };

function checkWorkbookSize(bytes: Buffer) {
  const invalid = "Use a valid .xlsx workbook with at most 20 MB of expanded data.";
  const end = bytes.lastIndexOf(Buffer.from([0x50,0x4b,0x05,0x06]));
  if (end < 0 || end + 22 > bytes.length || bytes.readUInt32LE(end + 4) !== 0) throw new Error(invalid);
  const entries = bytes.readUInt16LE(end + 10);
  let position = bytes.readUInt32LE(end + 16);
  let size = 0;
  if (entries > 500) throw new Error(invalid);
  for (let index = 0; index < entries; index++) {
    if (position + 46 > end || bytes.readUInt32LE(position) !== 0x02014b50) throw new Error(invalid);
    size += bytes.readUInt32LE(position + 24);
    if (size > 20_000_000) throw new Error(invalid);
    position += 46 + bytes.readUInt16LE(position + 28) + bytes.readUInt16LE(position + 30) + bytes.readUInt16LE(position + 32);
  }
  if (position > end) throw new Error(invalid);
}
export async function readSheet(file: File, maxRows = defaultMaxRows): Promise<Sheet> {
  if (file.size > 3_000_000) throw new Error("Use a file under 3 MB.");
  let data: string[][];
  if (/\.csv$/i.test(file.name)) {
    try { data = parse(await file.text(), { bom: true, skip_empty_lines: true, relax_column_count: true, to: maxRows + 2, max_record_size: 8000 }); }
    catch { throw new Error("The CSV could not be read. Check delimiters and quoted cells."); }
  } else if (/\.xlsx$/i.test(file.name)) {
    const bytes = Buffer.from(await file.arrayBuffer());
    checkWorkbookSize(bytes);
    try {
      const sheet = await readWorkbookSheet(bytes);
      data = sheet.map(row => row.map(cell => cell instanceof Date ? cell.toISOString().slice(0,10) : String(cell ?? "")));
    } catch { throw new Error("The Excel workbook could not be read."); }
  } else throw new Error("Choose an .xlsx or .csv file.");
  if (!data.length || data.length > maxRows + 1 || data.some(row => row.length > 80)) throw new Error("Use a header row, up to " + maxRows.toLocaleString("en-SG") + " data rows and at most 80 columns.");
  const headers = data[0].map(item => item.trim());
  const nonEmpty = headers.filter(Boolean);
  if (!nonEmpty.length || new Set(nonEmpty).size !== nonEmpty.length) throw new Error("Column headings must be unique and include at least one name.");
  return { headers, rows: data.slice(1) };
}

type Executor = postgres.Sql | postgres.TransactionSql;
export type ImportResult = {
  rows: { line: number; status: "ready" | "duplicate" | "error"; errors: string[]; row: Row | null }[];
  counts: { ready: number; duplicate: number; error: number; missing: number; badScore: number };
};

function withKey(row: Row): Row {
  if (row.kind === "registry") return { ...row, id: row.memberId };
  return row.id ? row : { ...row, id: createHash("sha256").update(naturalKey(row)).digest("hex").slice(0,32) };
}

async function lookup(tx: Executor, project: Project, memberIds: string[], kinds: string[], ids: string[] = []) {
  return tx<Row[]>`
    SELECT id, member_id AS "memberId", kind, record_date::text AS date, data AS values, revision
      FROM project_records WHERE project = ${project} AND kind = ANY(${kinds}::text[])
      AND (member_id = ANY(${memberIds}::text[]) OR id = ANY(${ids}::text[]))
    UNION ALL
    SELECT member_id, member_id, 'registry', '', jsonb_build_object('centre', centre), revision
      FROM seniors WHERE project = ${project} AND member_id = ANY(${memberIds}::text[])`;
}
function checkRecord(row: Row, registry: Set<string>, predictions: Map<string,Row>) {
  if (row.kind === "registry") return [];
  const errors: string[] = [];
  if (!registry.has(row.memberId)) errors.push("Member ID must already exist in this project's senior registry.");
  if (row.date > todaySingapore()) errors.push("Record date cannot be in the future.");
  if (row.kind === "validation") {
    const prediction = predictions.get(String(row.values.predictionId));
    if (!prediction || prediction.memberId !== row.memberId) errors.push("Prediction ID must belong to this Member ID and project.");
    else if (row.date < prediction.date) errors.push("Staff assessment cannot precede the AI prediction.");
  }
  return errors;
}

async function inspect(tx: Executor, project: Project, dataset: ImportDataset, raw: { line: number; record: Record<string,string> }[]) {
  const parsed = raw.map(item => ({ line: item.line, ...normalizeRecord(dataset, item.record) }));
  const proposed = parsed.flatMap(item => item.row ? [withKey(item.row)] : []);
  const existing = await lookup(tx, project, [...new Set(proposed.map(row => row.memberId))],
    [...new Set([...proposed.map(row => row.kind),"prediction"])], proposed.map(row => row.id));
  const registry = new Set(existing.filter(row => row.kind === "registry").map(row => row.memberId));
  const predictions = new Map(existing.filter(row => row.kind === "prediction").map(row => [row.id, row]));
  const byId = new Map(existing.map(row => [row.kind + ":" + row.id,row]));
  const byNatural = new Map(existing.map(row => [naturalKey(row),row]));
  const counts = { ready: 0, duplicate: 0, error: 0, missing: 0, badScore: 0 };
  const rows: ImportResult["rows"] = [];
  for (const item of parsed) {
    let status: ImportResult["rows"][number]["status"] = "ready";
    const row = item.row && withKey(item.row);
    const errors = [...item.errors];
    if (row) {
      errors.push(...checkRecord(row, registry, predictions));
      const match = byId.get(row.kind + ":" + row.id) ?? byNatural.get(naturalKey(row));
      if (match && !errors.length) {
        const oldValues = match.kind === "registry" ? { ...match.values, centre: canonicalCentre(String(match.values.centre)) ?? match.values.centre } : match.values;
        const equal = match.memberId === row.memberId && match.date === row.date &&
          JSON.stringify(Object.entries(oldValues).sort()) === JSON.stringify(Object.entries(row.values).sort());
        if (equal) { status = "duplicate"; errors.push("Identical record already exists or appears earlier in the file."); }
        else errors.push("Conflicting record. Use a manual correction to change the existing record.");
      }
    }
    if ((!row || errors.length) && status !== "duplicate") status = "error";
    if (status === "ready" && row) {
      byId.set(row.kind + ":" + row.id, row);
      byNatural.set(naturalKey(row), row);
    }
    counts[status]++;
    if (item.hints.missingId) counts.missing++;
    if (item.hints.badScore) counts.badScore++;
    rows.push({ line: item.line, status, errors, row });
  }
  return { rows, counts };
}

export function mapSheet(sheet: Sheet, dataset: ImportDataset, mapping: Record<string,string>) {
  const selected = columns[dataset].map(field => ({ ...field, index: sheet.headers.indexOf(mapping[field.key] || "////") }));
  if (selected.some(field => field.index < 0 && field.required)) throw new Error("Map every required field.");
  const indexes = selected.map(field => field.index).filter(index => index >= 0);
  if (new Set(indexes).size !== indexes.length) throw new Error("Map each source column to at most one field.");
  return sheet.rows.flatMap((cells, index) => cells.every(cell => !cell.trim()) ? [] : [{
    line: index + 2, record: Object.fromEntries(selected.map(field => [field.key, cells[field.index] ?? ""])),
  }]);
}

async function insertRows(tx: Executor, project: Project, rows: Row[], importId: string | null = null) {
  for (let offset = 0; offset < rows.length; offset += 400) {
    const batch = rows.slice(offset,offset + 400);
    if (batch[0]?.kind === "registry") {
      const payload = batch.map(row => ({ project, member_id: row.memberId, centre: String(row.values.centre), import_id: importId }));
      await tx`INSERT INTO seniors ${tx(payload, "project", "member_id", "centre", "import_id")}`;
    } else {
      const payload = batch.map(row => ({ project, kind: row.kind, id: row.id, member_id: row.memberId, record_date: row.date, data: tx.json(row.values), import_id: importId }));
      await tx`INSERT INTO project_records ${tx(payload, "project", "kind", "id", "member_id", "record_date", "data", "import_id")}`;
    }
  }
}

export function previewToken(result: ImportResult) {
  return createHash("sha256").update(JSON.stringify(result)).digest("hex");
}
export async function runImport(project: Project, dataset: ImportDataset, raw: ReturnType<typeof mapSheet>, actor: string, filename: string, expected?: string) {
  if (!sql) throw new Error("Connect a database to import.");
  if (!raw.length) throw new Error("The file contains no data rows.");
  if (expected === undefined) return inspect(sql, project, dataset, raw);
  return sql.begin(async tx => {
    await tx`SELECT id FROM projects WHERE id = ${project} FOR UPDATE`;
    const report = await inspect(tx, project, dataset, raw);
    if (previewToken(report) !== expected) throw new Error("The import preview changed. Preview the file again.");
    const { counts } = report;
    const [run] = await tx<{ id: string }[]>`INSERT INTO import_history (project,dataset,filename,actor,saved,failed,duplicates,missing_ids,invalid_scores,rollback_supported)
      VALUES (${project},${dataset},${filename.slice(0,180)},${actor},${counts.ready},${counts.error},${counts.duplicate},${counts.missing},${counts.badScore},true) RETURNING id::text`;
    await insertRows(tx, project, report.rows.flatMap(item => item.status === "ready" && item.row ? [item.row] : []), run.id);
    return report;
  });
}

export async function saveRecord(project: Project, dataset: ImportDataset, source: Record<string,string>, actor: string, edit?: { id: string; revision: number; memberId: string }) {
  if (!sql) throw new Error("Connect a database to edit records.");
  if (!edit) {
    return sql.begin(async tx => {
      await tx`SELECT id FROM projects WHERE id = ${project} FOR UPDATE`;
      const report = await inspect(tx, project, dataset, [{ line: 1, record: source }]);
      const [item] = report.rows;
      if (!item.row || item.status !== "ready") throw new Error(item.errors.join(" "));
      await insertRows(tx,project,[item.row]);
      await tx`INSERT INTO audit_log (project,actor,action,kind,record_id) VALUES (${project},${actor},'create',${item.row.kind},${item.row.id})`;
      return;
    });
  }
  const parsed = normalizeRecord(dataset, source);
  if (!parsed.row) throw new Error(parsed.errors.join(" "));
  const row = { ...parsed.row, id: edit.id };
  if (row.memberId !== edit.memberId) throw new Error("Member ID is fixed on saved records.");
  if (row.kind === "prediction") throw new Error("Original AI predictions are immutable. Add a new dated prediction to correct source data.");
  return sql.begin(async tx => {
    await tx`SELECT id FROM projects WHERE id = ${project} FOR UPDATE`;
    const existing = await lookup(tx, project, [row.memberId], [row.kind,"prediction"], [row.id]);
    const prior = existing.find(record => record.id === edit.id && record.memberId === edit.memberId && record.kind === row.kind);
    if (!prior || prior.revision !== edit.revision) throw new Error("This record has changed. Reload it before editing.");
    const errors = checkRecord(row, new Set(existing.filter(r => r.kind === "registry").map(r => r.memberId)),
      new Map(existing.filter(r => r.kind === "prediction").map(r => [r.id,r])));
    if (errors.length) throw new Error(errors.join(" "));
    if (existing.some(record => record.id !== row.id && naturalKey(record) === naturalKey(row))) throw new Error("A matching record already exists.");
    if (row.kind === "registry") {
      await tx`UPDATE seniors SET centre = ${String(row.values.centre)}, revision = revision + 1 WHERE project = ${project} AND member_id = ${row.memberId}`;
    } else {
      await tx`UPDATE project_records SET record_date = ${row.date}, data = ${tx.json(row.values)},
        revision = revision + 1, updated_at = now() WHERE project = ${project} AND kind = ${row.kind} AND id = ${row.id}`;
    }
    await tx`INSERT INTO audit_log (project,actor,action,kind,record_id,previous)
      VALUES (${project},${actor},'update',${row.kind},${row.id},${tx.json(prior)})`;
  });
}

