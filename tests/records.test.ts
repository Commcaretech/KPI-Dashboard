import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { columnGuess, columns, naturalKey, normalizeRecord } from "../lib/columns";
import { fmtPct, todaySingapore } from "../lib/model";
import { settingsSchema } from "../lib/settings";
import { defaultMethodology } from "../lib/model";

test("assessment versions and scores, required fields and incomplete review decisions",() => {
  const input = {memberId:"0001",date:"2025-01-02",instrument:"GDS",version:"GDS-15",score:"5",valid:"yes"};
  const baseline = normalizeRecord("baseline",input);
  assert.equal(baseline.row?.values.stage,"baseline");
  assert.equal(baseline.row?.memberId,"0001");
  assert.equal(normalizeRecord("baseline",{...input,score:"16"}).hints.badScore,true);
  assert.equal(normalizeRecord("baseline",{...input,version:"MMSE-30"}).row,null);
  assert.equal(normalizeRecord("baseline",{...input,date:"2025-02-30"}).row,null);
  assert.equal(normalizeRecord("registry",{centre:"Test"}).hints.missingId,true);
  assert.equal(normalizeRecord("validation",{memberId:"0001",date:"2025-01-02",predictionId:"id",status:"complete"}).row,null);
  assert.deepEqual(columnGuess(columns.registry,["member_id","Centre"]),{memberId:"member_id",centre:"Centre"});
  assert.equal(naturalKey(baseline.row!),naturalKey({...baseline.row!,id:"some-other-id"}));
});
test("approval requires explicit definitions and complete windows",() => {
  const baseline = {...defaultMethodology,effectiveDate:todaySingapore()};
  assert.ok(settingsSchema.safeParse(baseline).success);
  assert.ok(!settingsSchema.safeParse({...baseline,outcomeApproved:true,outcomeDefinition:"Draft"}).success);
  assert.ok(!settingsSchema.safeParse({...baseline,followupMinDays:350}).success);
  assert.equal(fmtPct(0),"0%");
  assert.equal(fmtPct(null),"—");
});
test("centre aliases map to Nanyang / Bukit Batok and unknown registry centres fail validation", () => {
  assert.equal(normalizeRecord("registry",{memberId:"0042",centre:"nanyang"}).row?.values.centre,"Nanyang");
  assert.equal(normalizeRecord("registry",{memberId:"0042",centre:"Tzu Chi SEEN @ Bukit Batok"}).row?.values.centre,"Bukit Batok");
  assert.match(normalizeRecord("registry",{memberId:"0042",centre:"Unknown centre"}).errors.join(" "),/must be one of Nanyang, Bukit Batok/);
});
test("the reported health target can change only with a funding reference", () => {
  const draft = {...defaultMethodology,effectiveDate:todaySingapore(),targets:{...defaultMethodology.targets,health:80}};
  assert.equal(settingsSchema.safeParse(draft).success,false);
  assert.equal(settingsSchema.safeParse({...draft,outcomeTargetReference:"Synthetic review decision"}).success,true);
});
test("migration enforces project scoping, prediction relationships and uniqueness", async () => {
  const db = new PGlite();
  try {
    await db.exec(await readFile(new URL("../db/001_initial.sql",import.meta.url),"utf8"));
    await db.exec("INSERT INTO seniors(project,member_id,centre) VALUES ('april','same','Test'), ('lharmoni','same','Test')");
    await db.exec("INSERT INTO project_records(project,kind,id,member_id,record_date,data) VALUES ('april','prediction','prediction-1','same','2025-01-01','{}')");
    await assert.rejects(db.exec(`INSERT INTO project_records(project,kind,id,member_id,record_date,data)
      VALUES ('april','prediction','prediction-1','same','2025-01-01','{}')`),/duplicate key/);
    await assert.rejects(db.exec(`INSERT INTO project_records(project,kind,id,member_id,record_date,data)
      VALUES ('april','validation','review-1','same','2025-01-02','{"predictionId":"other"}')`),/foreign key/);
    await assert.rejects(db.exec(`INSERT INTO project_records(project,kind,id,member_id,record_date,data)
      VALUES ('lharmoni','validation','review-1','same','2025-01-02','{"predictionId":"prediction-1"}')`),/check constraint/);
    await db.exec(`INSERT INTO project_records(project,kind,id,member_id,record_date,data)
      VALUES ('april','validation','review-1','same','2025-01-02','{"predictionId":"prediction-1"}')`);
    assert.equal((await db.query("SELECT * FROM project_records")).rows.length,2);
  } finally { await db.close(); }
});
