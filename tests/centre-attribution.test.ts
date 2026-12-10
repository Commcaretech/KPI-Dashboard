import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { calculate } from "../lib/analytics";
import { centresFromRows, prepareAttendanceExport } from "../lib/attendance-export";
import { normalizeRecord } from "../lib/columns";
import { defaultMethodology, type Row } from "../lib/model";

const headers = ["Activity Name", "Status", "Name/Member ID", "Is Client", "Gender",
  "Name/AAP Participated count this year", "Name/Age", "Has met KPI(AAP)", "Activity Name/AAC Centre"];
const row = (id: string, centre: string, flag = "yes") =>
  ["Tea Time", "Attended", id, "Yes", "Female", "10", "70", flag, centre];
const NY = "Tzu Chi SEEN @ Nanyang";
const BB = "Tzu Chi SEEN @ Bukit Batok";

test("attendance centre breakdown maps file centres to Nanyang / Bukit Batok", () => {
  const rows = [row("A", NY), row("B", NY), row("A", BB), row("C", BB, "no")];
  const centres = centresFromRows(rows);
  assert.deepEqual(centres, [
    { centre: "Bukit Batok", entries: 2, members: 2 },
    { centre: "Nanyang", entries: 2, members: 2 },
  ]);
  // Member A attended at both centres, so they count in both totals.
  const prepared = prepareAttendanceExport(headers, rows, { from: "2026-04-01", to: "2026-12-07" });
  assert.deepEqual(prepared.summary.centres, centres);
  assert.equal(prepared.summary.members, 3);
  assert.equal(prepared.summary.metAap, 2);
});

test("the centre filter comes from the registry only — no registry, no centres", () => {
  const empty = calculate("lharmoni", [], {}, defaultMethodology, "2026-12-10");
  assert.deepEqual(empty.filters.centres, []);
  // The merged code cannot produce the live cards "Seniors Onboarded —
  // Target 1,200" or "Programme Participation Rate — Target 60%": the
  // L'Harmoni KPIs are participation (target 1,000) and health (target 60%),
  // both null with no participation/study records.
  assert.equal(empty.kpis[0].label, "Programme Participation");
  assert.equal(empty.kpis[0].target, 1000);
  assert.equal(empty.kpis[0].actual, null);
  assert.equal(empty.kpis[1].label, "Health Outcome Achievement");
  assert.equal(empty.kpis[1].target, 60);
  assert.equal(empty.kpis[1].actual, null);
  const registry: Row[] = [
    { kind: "registry", id: "A", memberId: "A", date: "2026-04-01", values: { centre: "Nanyang" } },
    { kind: "registry", id: "B", memberId: "B", date: "2026-04-01", values: { centre: "Bukit Batok" } },
  ];
  const withRegistry = calculate("lharmoni", registry, {}, defaultMethodology, "2026-12-10");
  assert.deepEqual(withRegistry.filters.centres, ["Bukit Batok", "Nanyang"]);
});

test("registry built from the attendance file: 1,208 unique Member IDs, centres by majority", async () => {
  const text = await readFile(new URL("../../lharmoni-registry-2026-12-10.csv", import.meta.url), "utf8");
  const lines = text.trim().split(/\r?\n/);
  assert.equal(lines[0], "Member ID,Centre");
  const rows = lines.slice(1).map(line => line.split(","));
  assert.equal(rows.length, 1208);
  assert.equal(new Set(rows.map(r => r[0])).size, 1208);
  const counts = rows.reduce<Record<string, number>>((acc, [, centre]) => ({ ...acc, [centre]: (acc[centre] ?? 0) + 1 }), {});
  assert.deepEqual(counts, { "Nanyang": 763, "Bukit Batok": 445 });
  // Every row must import cleanly as a registry record.
  const errors = rows.flatMap(([memberId, centre]) =>
    normalizeRecord("registry", { memberId, centre }).errors);
  assert.deepEqual(errors, []);
});
