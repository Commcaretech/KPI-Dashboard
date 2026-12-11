import { isDate, mapCentre, todaySingapore } from "./model";

export const attendanceExportColumns = [
  "Activity Name", "Status", "Name/Member ID", "Is Client", "Gender",
  "Name/AAP Participated count this year", "Name/Age", "Has met KPI(AAP)", "Activity Name/AAC Centre",
] as const;

export type AttendanceExportSummary = {
  rows: number;
  members: number;
  metAap: number;
  missingMemberIds: number;
  conflictingAap: number;
  /** The period the workbook covers, supplied once per file at import —
   *  the workbook itself has no date column. Shown on the dashboard; it is
   *  a label for the whole export, NOT a per-row session date, so it is
   *  never used to fabricate dated participation records. */
  dateFrom: string | null;
  dateTo: string | null;
  /** Attended entries / unique attendees per centre, centres mapped to
   *  Nanyang / Bukit Batok at import. */
  centres: { centre: string; entries: number; members: number }[];
};

export type SavedAttendanceExport = AttendanceExportSummary & { importedAt: string };

/** Per-centre entries / unique attendees from stored workbook rows (column
 *  8 = centre, column 2 = Member ID, column 1 = Status). Centre strings are
 *  mapped to Nanyang / Bukit Batok; an unmapped string is kept as supplied
 *  so it is visible rather than silently dropped. A member attending at
 *  both centres counts in both centres' attendee totals. */
export function centresFromRows(sourceRows: string[][]) {
  const centreCounts = new Map<string, { entries: number; members: Set<string> }>();
  for (const row of sourceRows) {
    const id = (row[2] ?? "").trim();
    if (!id) continue;
    const centre = mapCentre((row[8] ?? "").trim()) ?? (row[8] ?? "").trim();
    const entry = centreCounts.get(centre) ?? { entries: 0, members: new Set<string>() };
    entry.entries++;
    if ((row[1] ?? "").trim().toLowerCase() !== "attended") { centreCounts.set(centre, entry); continue; }
    entry.members.add(id);
    centreCounts.set(centre, entry);
  }
  return [...centreCounts.entries()].map(([centre, counts]) => ({ centre, entries: counts.entries, members: counts.members.size })).sort((a, b) => a.centre.localeCompare(b.centre));
}

export function prepareAttendanceExport(headers: string[], rows: string[][], dateRange?: { from?: string; to?: string }) {
  const indexes = attendanceExportColumns.map(header => headers.indexOf(header));
  const missing = attendanceExportColumns.filter((_, i) => indexes[i] < 0);
  if (missing.length) throw new Error("Missing columns: " + missing.join(", "));
  const dateFrom = dateRange?.from?.trim() || null;
  const dateTo = dateRange?.to?.trim() || null;
  if ((dateFrom && !isDate(dateFrom)) || (dateTo && !isDate(dateTo))) throw new Error("The export date range must use YYYY-MM-DD.");
  if (dateFrom && dateTo && dateFrom > dateTo) throw new Error("The export start date must precede the end date.");
  if (dateTo && dateTo > todaySingapore()) throw new Error("The export end date cannot be in the future.");
  const sourceRows = rows.filter(row => row.some(cell => cell.trim())).map(row => indexes.map(index => row[index] ?? ""));
  if (!sourceRows.length) throw new Error("The workbook contains no attendance records.");
  const members = new Map<string, Set<string>>();
  let missingMemberIds = 0;
  for (const row of sourceRows) {
    const id = row[2].trim();
    if (!id) { missingMemberIds++; continue; }
    if (row[1].trim().toLowerCase() !== "attended") continue;
    const flags = members.get(id) ?? new Set<string>();
    const flag = row[7].trim().toLowerCase();
    if (flag === "yes" || flag === "no") flags.add(flag);
    members.set(id, flags);
  }
  const flags = Array.from(members.values());
  return { sourceRows, summary: {
    rows: sourceRows.length, members: members.size, missingMemberIds,
    metAap: flags.filter(flag => flag.has("yes") && !flag.has("no")).length,
    conflictingAap: flags.filter(flag => flag.size > 1).length,
    dateFrom, dateTo,
    centres: centresFromRows(sourceRows),
  } satisfies AttendanceExportSummary };
}
