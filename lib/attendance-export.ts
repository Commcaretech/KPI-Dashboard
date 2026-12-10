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
};

export type SavedAttendanceExport = AttendanceExportSummary & { importedAt: string };

export function prepareAttendanceExport(headers: string[], rows: string[][]) {
  const indexes = attendanceExportColumns.map(header => headers.indexOf(header));
  const missing = attendanceExportColumns.filter((_, i) => indexes[i] < 0);
  if (missing.length) throw new Error("Missing columns: " + missing.join(", "));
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
  } satisfies AttendanceExportSummary };
}
