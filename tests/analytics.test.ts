import { test } from "node:test";
import assert from "node:assert/strict";
import { calculate } from "../lib/analytics";
import { defaultMethodology, type Instrument, type Methodology, type Row } from "../lib/model";

const now = "2026-12-09";

test("custom targets keep count and percentage calculations and flag unresolved health targets", () => {
  const settings = {...defaultMethodology,version:2,effectiveDate:"2026-01-01",
    targets:{onboarding:750,risk:82,participation:900,health:80}};
  const april = calculate("april",[],{},settings,now);
  assert.deepEqual(april.kpis.map(item => item.target),[750,82]);
  assert.equal(april.kpis[0].denominator,750);
  assert.equal(april.kpis[0].effectiveDate,"2026-01-01");
  const draft = calculate("lharmoni",[],{},settings,now);
  assert.deepEqual(draft.kpis.map(item => item.target),[900,60]);
  assert.equal(draft.healthTargetPending,true);
  const confirmed = calculate("lharmoni",[],{}, {...settings,outcomeTargetReference:"Synthetic funding approval"},now);
  assert.equal(confirmed.kpis[1].target,80);
  assert.equal(confirmed.kpis[1].approval,"pending");
  assert.equal(confirmed.healthTargetPending,false);
});
function row(kind: Row["kind"], id: string, memberId: string, values: Row["values"] = {}, date = "2025-01-01"): Row {
  return { kind,id,memberId,values,date };
}
const registry = (id: string,centre = "Centre A") => row("registry",id,id,{centre});
const prediction = (id:string,memberId:string, date?:string) => row("prediction",id,memberId,{ tier:"high",flagged:true },date);
const review = (id:string,memberId:string,predictionId:string,status:string,confirmed = "", staffTier = "moderate") =>
  row("validation",id,memberId,{ predictionId,status,confirmed,staffTier },"2025-07-01");
const study = (id:string) => row("study",id,id,{eligible:true,cohort:"2025"});
const assessment = (member:string,instrument:Instrument,stage:string,score:number,date:string,version = {MMSE:"MMSE-30",SPPB:"SPPB-12",GDS:"GDS-15"}[instrument]) =>
  row("assessment",member+instrument+stage+date,member,{instrument,stage,score,version,valid:true},date);
const baseline = (member:string,instrument:Instrument,score:number,version?:string) => assessment(member,instrument,"baseline",score,"2025-01-01",version);
const followup = (member:string,instrument:Instrument,score:number,version?:string) => assessment(member,instrument,"year1",score,"2026-01-01",version);
const method: Methodology = {...defaultMethodology,version:1,followupMinDays:330,followupMaxDays:400,outcomeApproved:true,outcomeTargetReference:"Synthetic funding approval",outcomeDefinition:"Test rule",
  thresholds:{SPPB:{improve:1,decline:1},MMSE:{improve:2,decline:2},GDS:{improve:2,decline:2}}};

test("empty datasets preserve targets, project separation and unavailable results",() => {
  const april = calculate("april",[],{},defaultMethodology,now);
  const harmony = calculate("lharmoni",[],{},defaultMethodology,now);
  assert.deepEqual(april.kpis.map(k => [k.actual,k.target]),[[null,1000],[null,80]]);
  assert.deepEqual(harmony.kpis.map(k => [k.actual,k.target]),[[null,1000],[null,60]]);
  assert.equal(april.risk.total,null);
  assert.equal(harmony.study.total,null);
});
test("onboarding deduplicates and reporting filters leave the funding numerator intact",() => {
  const rows = [registry("1"),registry("2","Centre B"),row("onboarding","a","1",{qualified:true}),
    row("onboarding","b","1",{qualified:true}),row("onboarding","c","2",{qualified:false}),
    prediction("p","1"),prediction("q","2"),study("1")];
  const all = calculate("april",rows,{},defaultMethodology,now);
  const filtered = calculate("april",rows,{centre:"Centre A",cohort:"2025",from:"2025-12-01"},defaultMethodology,now);
  assert.equal(all.kpis[0].numerator,1);
  assert.equal(all.kpis[0].excluded,1);
  assert.deepEqual(filtered.kpis,all.kpis);
  assert.equal(all.risk.total,2);
  assert.equal(filtered.risk.total,null);
  assert.equal(calculate("lharmoni",rows,{},defaultMethodology,now).kpis[0].actual,null);
});
test("risk validation counts unique seniors, keeps tiers separate and reports inconclusive cases",() => {
  const rows = [prediction("old","1"),prediction("new","1","2025-06-01"),prediction("two","2"),prediction("three","3"),prediction("four","4"),
    review("v1","1","old","complete","no"),review("v2","1","new","complete","yes"),
    review("v3","2","two","inconclusive"),review("v4","3","three","review")];
  const result = calculate("april",rows,{},defaultMethodology,now);
  assert.equal(result.kpis[1].numerator,1);
  assert.equal(result.kpis[1].denominator,1);
  assert.equal(result.kpis[1].actual,100);
  assert.equal(result.kpis[1].status,"Provisional");
  assert.equal(result.kpis[1].pending,2);
  assert.equal(result.kpis[1].excluded,1);
  assert.equal(result.risk.exact,0);
  assert.equal(result.risk.over,100);
  assert.equal(result.risk.pending,1);
  const incl = calculate("april",rows,{}, {...defaultMethodology,inconclusive:"include",riskApproved:true,latestPredictionApproved:true},now);
  assert.equal(incl.kpis[1].denominator,2);
  assert.equal(incl.kpis[1].status,"Below target");
  assert.equal(incl.kpis[1].actual! - incl.kpis[1].target,-30);
  const unassessed = calculate("april",[prediction("pending","1")],{}, {...defaultMethodology,inconclusive:"exclude",riskApproved:true,latestPredictionApproved:true},now);
  assert.equal(unassessed.kpis[1].actual,null);
  assert.equal(unassessed.kpis[1].status,"Not available");
});
test("attendance is deduplicated for funding and optional qualifying sessions are distinct",() => {
  const attendance = (id:string,memberId:string,sessionId:string,category:string,qualifying = true) =>
    row("participation",id,memberId,{sessionId,category,qualifying,attendance:"attended"});
  const records = [attendance("a","1","s1","Physical"),attendance("b","1","s1","Physical"),
    attendance("c","1","s2","Social"),attendance("d","2","s2","Social"),attendance("e","3","s2","Social",false)];
  const all = calculate("lharmoni",records,{},defaultMethodology,now);
  assert.equal(all.kpis[0].actual,2);
  assert.deepEqual(all.programme.map(item => [item.label,item.count,item.entries,item.sessions]),[["Social",3,3,1],["Physical",1,2,1]]);
  assert.equal(calculate("lharmoni",records,{}, {...defaultMethodology,minSessions:2},now).kpis[0].actual,1);
});
test("outcome pairs use version, direction, thresholds and one result per senior",() => {
  const rows = [study("1"),study("2"),study("3"),study("4"),study("5"),
    baseline("1","MMSE",22),followup("1","MMSE",23),baseline("1","SPPB",6),followup("1","SPPB",8),
    baseline("1","GDS",8),followup("1","GDS",4),
    baseline("2","MMSE",22),followup("2","MMSE",19),baseline("2","SPPB",5),followup("2","SPPB",8),
    baseline("2","GDS",8),followup("2","GDS",4,"GDS-30"),
    baseline("3","MMSE",23),baseline("3","SPPB",8),followup("3","GDS",2),
    followup("4","MMSE",28),followup("4","SPPB",9),
    baseline("5","GDS",16,"GDS-30"),followup("5","GDS",11,"GDS-30")];
  const outcome = calculate("lharmoni",rows,{},method,now);
  assert.equal(outcome.kpis[1].actual,50);
  assert.equal(outcome.kpis[1].numerator,1);
  assert.equal(outcome.kpis[1].denominator,2);
  assert.equal(outcome.outcomes.missingBaseline,2);
  assert.equal(outcome.outcomes.missingFollowup,1);
  const cognitive = outcome.outcomes.domains.find(item => item.type === "MMSE")!;
  assert.equal(cognitive.outcomes[1].count,1);
  assert.equal(cognitive.outcomes[2].count,1);
  assert.equal(cognitive.baseline,22);
  assert.equal(cognitive.followup,21);
  const gds = outcome.outcomes.domains.find(item => item.type === "GDS")!;
  assert.equal(gds.paired,2);
  assert.equal(gds.baseline,null);
  assert.equal(gds.mixedVersions,true);
  const oneVersion = calculate("lharmoni",rows.filter(row => row.memberId !== "5"),{},method,now);
  assert.equal(oneVersion.outcomes.domains.find(item => item.type === "GDS")?.outcomes[0].count,1);
  assert.equal(calculate("lharmoni",rows,{}, {...method,declineDisqualifies:false},now).kpis[1].actual,100);
  const provisional = calculate("lharmoni",rows,{}, {...method,outcomeApproved:false,thresholds:{}},now);
  assert.equal(provisional.kpis[1].actual,null);
  assert.equal(provisional.outcomes.domains[0].paired,2);
  assert.equal(provisional.kpis[1].status,"Definition pending");
  const filtered = calculate("lharmoni",rows,{to:"2025-12-31"},method,now);
  assert.equal(filtered.outcomes.validFollowup,0);
  assert.deepEqual(filtered.kpis,outcome.kpis);
});
test("latest study eligibility controls the cumulative denominator",() => {
  const rows = [study("1"),row("study","revoked","1",{eligible:false,cohort:"2025"},"2026-03-01"),
    baseline("1","SPPB",6),followup("1","SPPB",8),baseline("1","MMSE",20),followup("1","MMSE",24)];
  const result = calculate("lharmoni",rows,{},method,now);
  assert.equal(result.kpis[1].actual,null);
  assert.equal(result.kpis[1].excluded,1);
  assert.equal(result.study.total,0);
});

test("unrounded percentage determines target status",() => {
  const rows = Array.from({length:501},(_,i) => [prediction("p"+i,String(i)),review("r"+i,String(i),"p"+i,"complete",i < 400 ? "yes":"no")]).flat();
  const result = calculate("april",rows,{}, {...defaultMethodology,riskApproved:true,inconclusive:"exclude",latestPredictionApproved:true},now);
  assert.equal(result.kpis[1].status,"Below target");
  assert.ok(result.kpis[1].actual! < 80);
});

