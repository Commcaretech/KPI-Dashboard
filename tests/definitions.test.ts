import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { calculate } from "../lib/analytics";
import { normalizeRecord } from "../lib/columns";
import { defaultMethodology, instruments, mapCentre, type ImportDataset, type Methodology, type Row } from "../lib/model";
import { settingsSchema } from "../lib/settings";
import { prepareAttendanceExport } from "../lib/attendance-export";

const now = "2026-12-09";
function row(kind: Row["kind"], id: string, memberId: string, values: Row["values"] = {}, date = "2025-01-01"): Row {
  return { kind, id, memberId, values, date };
}
const registry = (id: string) => row("registry", id, id, { centre: "Centre A" });
const method = (overrides: Partial<Methodology> = {}): Methodology => ({ ...defaultMethodology, ...overrides });

test("targets live in Settings, not in the calculation layer", () => {
  const custom = method({ targets: { onboarding: 500, risk: 70, participation: 800, health: 50 } });
  const rows = [registry("1"), row("onboarding", "a", "1", { qualified: true })];
  const april = calculate("april", rows, {}, custom, now);
  assert.equal(april.kpis[0].target, 500);
  assert.equal(april.kpis[1].target, 70);
  const harmony = calculate("lharmoni", rows, {}, custom, now);
  assert.equal(harmony.kpis[0].target, 800);
  assert.equal(harmony.kpis[1].target, 50);
  // Code defaults are unchanged until Settings confirms otherwise.
  assert.deepEqual(defaultMethodology.targets, { onboarding: 1000, risk: 80, participation: 1000, health: 60 });
  assert.equal(defaultMethodology.healthTargetConfirmed, true);
});

test("unapproved definitions stay provisional and never funding-ready; approval flips them", () => {
  const rows = [registry("1"), row("onboarding", "a", "1", { qualified: true })];
  const pending = calculate("april", rows, {}, method(), now);
  assert.equal(pending.kpis[0].status, "Provisional");
  assert.equal(pending.kpis[0].fundingReady, false);
  assert.equal(pending.kpis[0].approval, "pending");
  const approved = calculate("april", rows, {}, method({ onboardingApproved: true, onboardingDefinition: "Confirmed rule", approver: "Funding team lead" }), now);
  assert.equal(approved.kpis[0].status, "Below target");
  assert.equal(approved.kpis[0].fundingReady, true);
  const empty = calculate("april", [], {}, method(), now);
  assert.equal(empty.kpis[0].status, "Definition pending");
  assert.equal(empty.kpis[0].fundingReady, false);
});

test("L'Harmoni health target is confirmed at 60% — the 80% live figure was wrong", () => {
  assert.deepEqual(defaultMethodology.targets, { onboarding: 1000, risk: 80, participation: 1000, health: 60 });
  assert.equal(defaultMethodology.healthTargetConfirmed, true);
  const harmony = calculate("lharmoni", [], {}, method(), now);
  assert.equal(harmony.kpis[1].target, 60);
  assert.equal(harmony.kpis[1].targetDisputed, false);
  assert.equal(harmony.targetDiscrepancy, null);
  // Un-confirming it again re-flags the KPI, so the mechanism still works.
  const unconfirmed = calculate("lharmoni", [], {}, method({ healthTargetConfirmed: false }), now);
  assert.equal(unconfirmed.kpis[1].targetDisputed, true);
  const april = calculate("april", [], {}, method(), now);
  assert.equal(april.targetDiscrepancy, null);
});

test("Settings approval requires an approver, a definition and valid targets", () => {
  const base = { ...defaultMethodology, effectiveDate: "2026-12-09" };
  assert.ok(settingsSchema.safeParse(base).success);
  assert.ok(!settingsSchema.safeParse({ ...base, targets: { onboarding: 0, risk: 80, participation: 1000, health: 60 } }).success);
  assert.ok(!settingsSchema.safeParse({ ...base, targets: { onboarding: 1000, risk: 101, participation: 1000, health: 60 } }).success);
  // Approving a definition without naming who approved it is rejected.
  assert.ok(!settingsSchema.safeParse({ ...base, onboardingApproved: true, onboardingDefinition: "Rule", approver: "" }).success);
  assert.ok(settingsSchema.safeParse({ ...base, onboardingApproved: true, onboardingDefinition: "Rule", approver: "Funding team lead" }).success);
  // Confirming the health target without an approver is rejected.
  assert.ok(!settingsSchema.safeParse({ ...base, healthTargetConfirmed: true, approver: "" }).success);
  assert.ok(settingsSchema.safeParse({ ...base, healthTargetConfirmed: true, approver: "Funding team lead" }).success);
});

test("MoCA and IADL are rejected everywhere — only SPPB, MMSE and GDS are used", () => {
  const base = { memberId: "0001", date: "2025-01-02", valid: "yes" };
  assert.equal(normalizeRecord("assessment", { ...base, instrument: "MoCA", version: "MoCA-30", score: "25", stage: "baseline" }).row, null);
  assert.equal(normalizeRecord("assessment", { ...base, instrument: "IADL", version: "IADL-8", score: "8", stage: "baseline" }).row, null);
  // The three kept instruments are unchanged.
  assert.equal(normalizeRecord("assessment", { ...base, instrument: "MMSE", version: "MMSE-30", score: "28", stage: "baseline" }).row?.values.instrument, "MMSE");
  assert.equal(normalizeRecord("assessment", { ...base, instrument: "SPPB", version: "SPPB-12", score: "8", stage: "baseline" }).row?.values.instrument, "SPPB");
  assert.equal(normalizeRecord("assessment", { ...base, instrument: "GDS", version: "GDS-15", score: "5", stage: "baseline" }).row?.values.instrument, "GDS");
  assert.deepEqual(instruments, ["SPPB", "MMSE", "GDS"]);
});

test("assessment overview lists only SPPB, MMSE and GDS", () => {
  const study = (id: string) => row("study", id, id, { eligible: true, cohort: "2025" });
  const assessment = (member: string, instrument: string, stage: string, score: number, date: string, version: string) =>
    row("assessment", member + instrument + stage + date, member, { instrument, stage, score, version, valid: true }, date);
  const rows = [study("1"),
    assessment("1", "MMSE", "baseline", 22, "2025-01-01", "MMSE-30"), assessment("1", "MMSE", "year1", 24, "2026-01-01", "MMSE-30"),
    assessment("1", "SPPB", "baseline", 6, "2025-01-01", "SPPB-12"), assessment("1", "SPPB", "year1", 8, "2026-01-01", "SPPB-12")];
  const methods = method({ version: 1, followupMinDays: 330, followupMaxDays: 400, outcomeApproved: true, outcomeDefinition: "Test rule",
    thresholds: { SPPB: { improve: 1, decline: 1 }, MMSE: { improve: 2, decline: 2 } } });
  const result = calculate("lharmoni", rows, {}, methods, now);
  assert.equal(result.kpis[1].numerator, 1);
  assert.equal(result.kpis[1].denominator, 1);
  assert.deepEqual(result.assessmentOverview.map(item => item.type), ["SPPB", "MMSE", "GDS"]);
});

test("migration 003_import_provenance links rows to their import run for whole-run deletion", async () => {
  const db = new PGlite();
  try {
    await db.exec(await readFile(new URL("../db/001_initial.sql", import.meta.url), "utf8"));
    await db.exec(await readFile(new URL("../db/002_lharmoni_attendance.sql", import.meta.url), "utf8"));
    await db.exec(await readFile(new URL("../db/003_import_provenance.sql", import.meta.url), "utf8"));
    const columns = (await db.query("SELECT column_name FROM information_schema.columns WHERE table_name = 'project_records' AND column_name = 'import_id'")).rows;
    assert.equal(columns.length, 1);
    const seniorColumns = (await db.query("SELECT column_name FROM information_schema.columns WHERE table_name = 'seniors' AND column_name = 'import_id'")).rows;
    assert.equal(seniorColumns.length, 1);
    await db.exec("INSERT INTO import_history (project,dataset,filename,actor,saved,failed,duplicates,missing_ids,invalid_scores) VALUES ('april','registry','run.xlsx','tester',1,0,0,0,0)");
    const [{ id }] = (await db.query("SELECT id FROM import_history")).rows as { id: number }[];
    await db.exec(`INSERT INTO seniors(project,member_id,centre,import_id) VALUES ('april','m1','Centre A',${id})`);
    await db.exec(`INSERT INTO project_records(project,kind,id,member_id,record_date,data,import_id) VALUES ('april','onboarding','o1','m1','2025-01-01','{"qualified":true}',${id})`);
    // Deleting the run removes its rows; a bad import id is rejected by the foreign key.
    await assert.rejects(db.exec("INSERT INTO project_records(project,kind,id,member_id,record_date,data,import_id) VALUES ('april','onboarding','o2','m1','2025-01-02','{}',999999)"), /foreign key/);
    await db.exec(`DELETE FROM project_records WHERE project = 'april' AND import_id = ${id}`);
    await db.exec(`DELETE FROM seniors WHERE project = 'april' AND import_id = ${id}`);
    await db.exec(`DELETE FROM import_history WHERE id = ${id}`);
    assert.equal((await db.query("SELECT * FROM project_records")).rows.length, 0);
    assert.equal((await db.query("SELECT * FROM seniors")).rows.length, 0);
  } finally { await db.close(); }
});

test("centres are only Nanyang and Bukit Batok, mapped at import", () => {
  assert.equal(mapCentre("Tzu Chi SEEN @ Nanyang"), "Nanyang");
  assert.equal(mapCentre("Tzu Chi SEEN @ Bukit Batok"), "Bukit Batok");
  assert.equal(mapCentre("Nanyang"), "Nanyang");
  assert.equal(mapCentre("Bukit Batok"), "Bukit Batok");
  assert.equal(mapCentre("Somewhere Else"), null);
  // Registry import maps the file centre string and rejects unknown centres.
  assert.equal(normalizeRecord("registry", { memberId: "0001", centre: "Tzu Chi SEEN @ Nanyang" }).row?.values.centre, "Nanyang");
  assert.equal(normalizeRecord("registry", { memberId: "0001", centre: "Tzu Chi SEEN @ Bukit Batok" }).row?.values.centre, "Bukit Batok");
  assert.equal(normalizeRecord("registry", { memberId: "0001", centre: "Somewhere Else" }).row, null);
  // Centre filters list only the two mapped centres.
  const rows = [registry("1"), registry("2")];
  const result = calculate("april", rows.map((r, i) => i === 0 ? { ...r, values: { centre: "Nanyang" } } : { ...r, values: { centre: "Bukit Batok" } }), {}, method(), now);
  assert.deepEqual(result.filters.centres, ["Bukit Batok", "Nanyang"]);
});

test("health outcomes count only Member IDs already imported — others are ignored, not failed", () => {
  const study = (id: string) => row("study", id, id, { eligible: true, cohort: "2025" });
  const assessment = (member: string, instrument: string, stage: string, score: number, date: string, version: string) =>
    row("assessment", member + instrument + stage + date, member, { instrument, stage, score, version, valid: true }, date);
  const methods = method({ version: 1, followupMinDays: 330, followupMaxDays: 400, outcomeApproved: true, outcomeDefinition: "Test rule",
    thresholds: { SPPB: { improve: 1, decline: 1 }, MMSE: { improve: 2, decline: 2 } } });
  // Senior "9" has a full improving pair but was never enrolled/imported.
  const rows = [study("1"),
    assessment("1", "MMSE", "baseline", 22, "2025-01-01", "MMSE-30"), assessment("1", "MMSE", "year1", 24, "2026-01-01", "MMSE-30"),
    assessment("1", "SPPB", "baseline", 6, "2025-01-01", "SPPB-12"), assessment("1", "SPPB", "year1", 8, "2026-01-01", "SPPB-12"),
    assessment("9", "MMSE", "baseline", 10, "2025-01-01", "MMSE-30"), assessment("9", "MMSE", "year1", 28, "2026-01-01", "MMSE-30"),
    assessment("9", "SPPB", "baseline", 1, "2025-01-01", "SPPB-12"), assessment("9", "SPPB", "year1", 12, "2026-01-01", "SPPB-12")];
  const result = calculate("lharmoni", rows, {}, methods, now);
  assert.equal(result.kpis[1].numerator, 1);
  assert.equal(result.kpis[1].denominator, 1);
  assert.equal(result.study.total, 1);
  assert.match(result.kpis[1].included, /only for Member IDs already imported/i);
});

test("manual entry covers all APRIL datasets with import-equivalent validation", async () => {
  const { projectDatasets } = await import("../lib/model");
  assert.deepEqual(projectDatasets.april, ["registry", "onboarding", "prediction", "validation", "assessment", "study", "usage"]);
  const base = { memberId: "0001", date: "2025-01-02" };
  const valid: Record<string, Record<string, string>> = {
    registry: { memberId: "0001", centre: "Nanyang" },
    onboarding: { ...base, qualified: "yes" },
    prediction: { ...base, id: "p1", tier: "high", flagged: "yes" },
    validation: { ...base, id: "v1", predictionId: "p1", status: "complete", confirmed: "yes", staffTier: "moderate" },
    assessment: { ...base, instrument: "MMSE", version: "MMSE-30", score: "25", stage: "baseline", valid: "yes" },
    study: { ...base, id: "s1", cohort: "2025", eligible: "yes" },
    usage: { ...base, id: "u1", tool: "APRIL Buddy" },
  };
  for (const [dataset, record] of Object.entries(valid)) {
    const parsed = normalizeRecord(dataset as ImportDataset, record);
    assert.equal(parsed.errors.join(" "), "", dataset + " should validate: " + parsed.errors.join(" "));
    assert.ok(parsed.row, dataset + " should produce a record");
  }
  // Validation still needs a prediction that belongs to the Member ID at import time — normalize alone cannot check that, so a bad instrument must still fail here.
  assert.equal(normalizeRecord("assessment", { ...base, instrument: "GDS", version: "GDS-99", score: "5", stage: "baseline", valid: "yes" }).row, null);
});

test("staff tools are not gated by AAC_PRIVATE_WORKSPACE — single page, no gate", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  const route = await readFile(new URL("../app/api/[action]/route.ts", import.meta.url), "utf8");
  const db = await readFile(new URL("../lib/db.ts", import.meta.url), "utf8");
  for (const [name, source] of [["app/page.tsx", page], ["app/api/[action]/route.ts", route]]) {
    assert.ok(!source.includes("privateWorkspaceEnabled"), name + " must not reference the removed gate");
    assert.ok(!source.includes("AAC_PRIVATE_WORKSPACE"), name + " must not reference the removed flag");
  }
  assert.ok(db.includes("staffToolsEnabled"), "lib/db.ts must expose staffToolsEnabled");
  assert.match(db, /anyone[\s\S]*open the URL/i, "the gate removal must carry its warning in lib/db.ts");
});

test("attendance export requires a date range and maps centres to Nanyang / Bukit Batok", () => {
  const headers = ["Activity Name", "Status", "Name/Member ID", "Is Client", "Gender", "Name/AAP Participated count this year", "Name/Age", "Has met KPI(AAP)", "Activity Name/AAC Centre"];
  const rows = [
    ["Tea Time", "Attended", "CTH-1", "No", "FEMALE", "8", "61", "Yes", "Tzu Chi SEEN @ Nanyang"],
    ["Tea Time", "Attended", "CTH-2", "No", "MALE", "9", "78", "No", "Tzu Chi SEEN @ Bukit Batok"],
    ["Tea Time", "Attended", "CTH-1", "No", "FEMALE", "8", "61", "Yes", "Tzu Chi SEEN @ Nanyang"],
  ];
  const { summary } = prepareAttendanceExport(headers, rows, { from: "2026-01-01", to: "2026-06-30" });
  assert.equal(summary.rows, 3);
  assert.equal(summary.members, 2);
  assert.equal(summary.metAap, 1);
  assert.equal(summary.dateFrom, "2026-01-01");
  assert.equal(summary.dateTo, "2026-06-30");
  assert.deepEqual(summary.centres, [
    { centre: "Bukit Batok", entries: 1, members: 1 },
    { centre: "Nanyang", entries: 2, members: 1 },
  ]);
  assert.throws(() => prepareAttendanceExport(headers, rows, { from: "2026-06-30", to: "2026-01-01" }), /start date must precede/i);
  assert.throws(() => prepareAttendanceExport(headers, rows, { from: "2026-01-01", to: "2999-01-01" }), /cannot be in the future/i);
});

test("no funding weights are used — the live 30% / 70% figures are ignored", async () => {
  const readme = await readFile(new URL("../README.md", import.meta.url), "utf8");
  assert.match(readme, /No funding weights are used/i);
  const model = await readFile(new URL("../lib/model.ts", import.meta.url), "utf8");
  assert.ok(!model.includes("30%") || model.includes("ignored/removed"), "lib/model.ts must not present funding weights as live");
  assert.ok(!/contributes 30%|contributes 70%/.test(readme), "README must not state funding weights as fact");
});
