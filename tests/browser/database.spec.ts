import { test, expect } from "@playwright/test";
import writeWorkbook from "write-excel-file/node";
import { readSheet } from "read-excel-file/node";
import { readFile } from "node:fs/promises";
import postgres from "postgres";
import { attendanceExportColumns } from "../../lib/attendance-export";

test.skip(!process.env.TEST_DATABASE,"Start the isolated PostgreSQL test server first.");
test.setTimeout(120_000);

test("L’Harmoni imports the nine-column attendance format without dates", async ({page}) => {
  await page.goto("/");
  await page.getByRole("button",{name:"Project L’Harmoni",exact:true}).click();
  await page.getByRole("button",{name:"Import data",exact:true}).click();
  const tools = page.getByRole("region",{name:"Data Management"});
  await expect(tools.getByRole("heading",{name:"Import L’Harmoni attendance export",exact:true})).toBeVisible();
  await expect(page.getByRole("heading",{name:"Project L’Harmoni",exact:true})).toBeAttached();
  await expect(page.getByRole("heading",{name:"Official KPI Performance"})).toBeAttached();
  const rows = Array.from({length:26}, () => ["Test activity","Attended","SYN-001","Yes","F",8,66,"Yes","Test centre"]);
  const workbook = await writeWorkbook([[...attendanceExportColumns],...rows]).toBuffer();
  await page.getByLabel("Attendance export",{exact:true}).setInputFiles({
    name:"member_attendances.xlsx",mimeType:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",buffer:Buffer.from(workbook),
  });
  await page.getByRole("button",{name:"Preview attendance export"}).click();
  await expect(page.getByText("26 rows · 1 unique attendees · 1 marked as meeting the AAP KPI")).toBeVisible();
  await page.getByRole("button",{name:"Import attendance export",exact:true}).click();
  await expect(page.getByText("Attendance export imported.",{exact:true})).toBeVisible();
  await page.getByText("View imported attendance rows",{exact:true}).click();
  const imported = page.locator(".attendance-import table");
  await expect(imported.getByRole("columnheader")).toHaveCount(9);
  await expect(imported.getByRole("row")).toHaveCount(26);
  await page.getByRole("button",{name:"Next 25"}).click();
  await expect(imported.getByRole("row")).toHaveCount(2);
  await page.getByRole("button",{name:"Preview attendance export"}).click();
  await expect(page.getByText("This attendance export has already been imported.")).toBeVisible();
  await page.getByRole("button",{name:"Project L’Harmoni",exact:true}).click();
  await expect(page.getByText("26 source rows · 1 unique attendees · 1 marked as meeting the AAP KPI")).toBeVisible();
  expect(await (await page.request.get("/api/dashboard?project=lharmoni")).text()).not.toContain("SYN-001");
  await page.getByRole("button",{name:"Import attendance data"}).click();
  await page.getByRole("button",{name:"Delete import",exact:true}).click();
  await page.getByRole("button",{name:"Cancel",exact:true}).click();
  await page.getByRole("button",{name:"Delete import",exact:true}).click();
  await page.getByRole("button",{name:"Confirm deletion",exact:true}).click();
  await expect(page.getByText("Deleted",{exact:true})).toBeVisible();
  const summary = await (await page.request.get("/api/dashboard?project=lharmoni")).json();
  expect(summary.attendanceExport).toBeNull();
});

test("the private workspace supports staff operations without signing in", async ({page}) => {
  await page.goto("/");
  await expect(page.getByRole("heading",{name:"Project APRIL",exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Workspace"}).click();
  await page.getByRole("button",{name:"Data Management"}).click();
  const excel = await writeWorkbook([["member_id","Centre"],["T-001","Nanyang"]]).toBuffer();
  await page.getByLabel("File",{exact:true}).setInputFiles({name:"test-registry.xlsx",mimeType:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",buffer:Buffer.from(excel)});
  await page.getByRole("button",{name:"Read columns"}).click();
  await page.getByRole("button",{name:"Preview import"}).click();
  await expect(page.getByText("1 ready · 0 duplicates · 0 failed")).toBeVisible();
  await page.getByRole("button",{name:"Confirm 1 records"}).click();
  await expect(page.getByText("1 saved · 0 duplicates · 0 failed").first()).toBeVisible();
  await page.getByRole("combobox",{name:"Dataset",exact:true}).selectOption("onboarding");
  await page.getByLabel("File",{exact:true}).setInputFiles({name:"test-onboarding.csv",mimeType:"text/csv",buffer:Buffer.from(
    "Member ID,Record date,Qualified onboarding\nT-001,2025-01-01,yes\nT-001,2025-01-01,yes\nT-MISSING,2025-01-01,yes\n")});
  await page.getByRole("button",{name:"Read columns"}).click();
  await page.getByRole("button",{name:"Preview import"}).click();
  await expect(page.getByText("1 ready · 1 duplicates · 1 failed")).toBeVisible();
  const issues = page.waitForEvent("download");
  await page.getByRole("button",{name:"Download failed rows"}).click();
  const issuePath = await (await issues).path();
  expect(await readFile(issuePath,"utf8")).toContain("T-MISSING");
  await page.getByRole("button",{name:"Confirm 1 records"}).click();
  await expect(page.getByText("1 saved · 1 duplicates · 1 failed").first()).toBeVisible();
  await page.getByRole("button",{name:"Project APRIL",exact:true}).click();
  await expect(page.getByText("1 of 1,000 seniors",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Present",exact:true}).click();
  await expect(page.getByText("1 of 1,000 seniors",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Exit",exact:true}).click();
  await page.getByRole("button",{name:"Workspace"}).click();
  await page.getByRole("button",{name:"Assessment Records"}).click();
  await expect(page.getByRole("region",{name:"Assessment Records"})).toBeVisible();
  await expect(page.getByRole("heading",{name:"Project APRIL",exact:true})).toBeAttached();
  await page.getByRole("combobox",{name:"Dataset",exact:true}).selectOption("onboarding");
  await page.getByRole("button",{name:"Edit",exact:true}).click();
  await page.getByRole("combobox",{name:/Qualified onboarding/}).selectOption("false");
  await page.getByRole("button",{name:"Save record"}).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  const filteredDownload = page.waitForEvent("download");
  await page.getByRole("button",{name:"Export filtered records"}).click();
  expect(await readFile(await (await filteredDownload).path(),"utf8")).toContain('"T-001"');
  await page.getByRole("button",{name:"Project APRIL",exact:true}).click();
  await expect(page.getByText("0 of 1,000 seniors",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Workspace"}).click();
  await page.getByRole("button",{name:"Settings",exact:true}).click();
  await expect(page.getByRole("region",{name:"Methodology Settings"})).toBeVisible();
  await expect(page.getByRole("heading",{name:"Official KPI Performance"})).toBeAttached();
  await page.getByLabel("Qualifying onboarding definition").fill("Synthetic verification only");
  await page.getByLabel("Onboarding definition approved").check();
  await page.getByRole("button",{name:"Save methodology version"}).click();
  await expect(page.getByText("Saved methodology v1.")).toBeVisible();
  await page.getByRole("button",{name:"Project APRIL",exact:true}).click();
  await expect(page.getByText("Below target",{exact:true}).first()).toBeVisible();
  await page.getByRole("button",{name:"Export report",exact:true}).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button",{name:"Aggregated Excel"}).click();
  const report = await download;
  expect(report.suggestedFilename()).toMatch(/\.xlsx$/);
  const reportRows = await readSheet(await report.path());
  expect(reportRows.find(row => row[0] === "Senior Onboarding")?.slice(1,6)).toEqual(["0","1,000 seniors",0,1000,"Below target"]);
  expect(JSON.stringify(reportRows)).not.toContain("T-001");
  const pdf = page.waitForEvent("download");
  await page.getByRole("button",{name:"Executive PDF"}).click();
  const pdfBytes = await readFile(await (await pdf).path());
  expect(pdfBytes.toString()).toContain("Senior Onboarding");
  expect(pdfBytes.toString()).not.toContain("T-001");
  await page.evaluate(() => { window.print = () => { document.body.dataset.printPreview = document.querySelector(".print-output")?.textContent ?? ""; }; });
  await page.getByRole("button",{name:"Printable dashboard"}).click();
  await expect(page.locator("body")).toHaveAttribute("data-print-preview",/Senior Onboarding/);
  expect(await page.locator("body").getAttribute("data-print-preview")).not.toContain("T-001");
});

test("the private workspace opens both projects and has no account routes",async ({page}) => {
  await page.goto("/");
  await expect(page.getByRole("heading",{name:"Project APRIL",exact:true})).toBeVisible();
  await expect(page.getByRole("button",{name:"Project L’Harmoni"})).toBeVisible();
  expect((await page.request.get("/api/records?project=april")).status()).toBe(200);
  expect((await page.request.post("/api/signin")).status()).toBe(404);
  expect((await page.request.post("/api/signout")).status()).toBe(404);
});

test("dataset imports validate, update project totals and support audited deletion", async ({request,baseURL}) => {
  const memberId = "000042";
  const date = "2025-02-01";
  const headers = { origin: new URL(baseURL!).origin };
  type Project = "april" | "lharmoni";
  type SheetRow = Record<string,string>;
  const runs: {project:Project;id:string;dataset:string}[] = [];
  const endpoint = (action:string,project:Project) => "/api/" + action + "?project=" + project;
  async function send(project:Project,dataset:string,rows:SheetRow[],token?:string) {
    const keys = [...new Set(rows.flatMap(row => Object.keys(row)))];
    const cells = [keys,...rows.map(row => keys.map(key => row[key] ?? ""))];
    const file = dataset === "registry"
      ? {name:"synthetic-registry.xlsx",mimeType:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        buffer:Buffer.from(await writeWorkbook(cells).toBuffer())}
      : {name:"synthetic-"+dataset+".csv",mimeType:"text/csv",buffer:Buffer.from(cells.map(row => row.join(",")).join("\n"))};
    const response = await request.post(endpoint(token ? "import" : "preview",project),{
      headers, multipart:{ dataset, mapping:JSON.stringify(Object.fromEntries(keys.map(key => [key,key]))),
        file, ...(token ? {token} : {}) },
    });
    expect(response.ok(), await response.text()).toBeTruthy();
    return response.json();
  }
  async function save(project:Project,dataset:string,rows:SheetRow[]) {
    const preview = await send(project,dataset,rows);
    expect(preview.counts.ready).toBeGreaterThan(0);
    await send(project,dataset,rows,preview.token);
    const history = await (await request.get(endpoint("history",project))).json();
    runs.push({project,dataset,id:history.find((item:{dataset:string}) => item.dataset === dataset).id});
    return preview;
  }
  const dashboard = async (project:Project,query = "") => (await request.get(endpoint("dashboard",project)+query)).json();
  await save("april","registry",[{memberId,centre:"Nanyang"}]);
  const apr = {memberId,date};
  const checks = await save("april","onboarding",[{...apr,qualified:"yes"},{...apr,memberId:"",qualified:"yes"},{...apr,date:"2099-01-01",qualified:"yes"}]);
  expect(checks.counts).toMatchObject({ready:1,error:2,missing:1});
  expect(checks.sample[2].errors.join(" ")).toMatch(/future/);
  expect((await send("april","onboarding",[{...apr,qualified:"yes"}])).counts.duplicate).toBe(1);
  expect((await send("april","onboarding",[{...apr,qualified:"no"}])).sample[0].errors.join(" ")).toMatch(/manual correction/);
  await save("april","prediction",[{...apr,id:"synthetic-prediction",tier:"high",flagged:"yes"}]);
  await save("april","validation",[{...apr,predictionId:"synthetic-prediction",confirmed:"yes",status:"complete"}]);
  await save("april","assessment",[{...apr,instrument:"MMSE",version:"MMSE-30",score:"26",valid:"yes",stage:"baseline"},
    {...apr,instrument:"MMSE",version:"MMSE-30",score:"31",valid:"yes",stage:"baseline"}]);
  await save("april","study",[{...apr,cohort:"Synthetic study",eligible:"yes"}]);
  await save("april","usage",[{...apr,tool:"APRIL Buddy"}]);
  const aprData = await dashboard("april");
  expect(aprData.imports).toMatchObject({missing:1,invalid:1});
  expect(aprData.filters.cohorts).toContain("Synthetic study");
  expect(aprData.kpis[1].numerator).toBe(1);
  expect((await dashboard("april","&centre=Tzu%20Chi%20SEEN%20%40%20Bukit%20Batok")).risk.total).toBeNull();
  expect((await dashboard("april","&cohort=Synthetic%20study")).risk.total).toBe(1);
  const registry = await request.get(endpoint("records","april")+"&kind=registry&member="+memberId);
  expect((await registry.json()).rows[0].memberId).toBe(memberId);
  await save("lharmoni","registry",[{memberId,centre:"Bukit Batok"}]);
  await save("lharmoni","participation",[{...apr,programme:"Synthetic activity",category:"Exercise",sessionId:"session-1",attendance:"attended",qualifying:"yes"}]);
  await save("lharmoni","study",[{...apr,cohort:"Synthetic study",eligible:"yes"}]);
  await save("lharmoni","baseline",[{...apr,instrument:"SPPB",version:"SPPB-12",score:"8",valid:"yes"}]);
  await save("lharmoni","followup",[{...apr,date:"2026-02-01",instrument:"SPPB",version:"SPPB-12",score:"9",valid:"yes",stage:"year1"}]);
  expect((await dashboard("lharmoni")).kpis[0].numerator).toBe(1);
  const privateRecords = await (await request.get(endpoint("records","april")+"&kind=usage")).json();
  const record = privateRecords.rows.find((item:{memberId:string}) => item.memberId === memberId);
  const deleted = await request.post(endpoint("delete-record","april"),{headers,data:{kind:"usage",id:record.id,revision:record.revision}});
  expect(deleted.ok(),await deleted.text()).toBeTruthy();
  expect((await request.post(endpoint("delete-import","april"),{headers,data:{id:runs[0].id}})).status()).toBe(400);
  for (const run of runs.reverse()) {
    const response = await request.post(endpoint("delete-import",run.project),{headers,data:{id:run.id}});
    expect(response.ok(),await response.text()).toBeTruthy();
  }
  expect((await dashboard("lharmoni")).kpis[0].numerator).toBeNull();
  expect((await dashboard("april")).kpis[1].numerator).toBeNull();
  if (process.env.TEST_DATABASE_URL) {
    const db = postgres(process.env.TEST_DATABASE_URL,{max:1,prepare:false});
    try {
      const [entry] = await db`SELECT count(*)::int AS count FROM audit_log WHERE action = 'delete-import'`;
      expect(entry.count).toBeGreaterThanOrEqual(runs.length);
      const [single] = await db`SELECT record_id FROM audit_log WHERE action = 'delete' AND record_id = ${record.id}`;
      expect(single.record_id).toBe(record.id);
    } finally { await db.end(); }
  }
});

test("raw-record CSV rejects export above 10,000 rows", async ({request}) => {
  test.skip(!process.env.TEST_DATABASE_URL,"Set TEST_DATABASE_URL to the disposable database used by the private workspace.");
  const db = postgres(process.env.TEST_DATABASE_URL!,{max:1,prepare:false});
  const memberId = "SYN-CAP-ONLY";
  try {
    await db.begin(async tx => {
      await tx`INSERT INTO seniors(project,member_id,centre) VALUES ('april',${memberId},'Nanyang')`;
      await tx`INSERT INTO project_records(project,kind,id,member_id,record_date,data)
        SELECT 'april','usage','synthetic-cap-' || i,${memberId},DATE '2025-02-01','{}'
        FROM generate_series(1,10001) i`;
    });
    const result = await request.get("/api/record-export?project=april&kind=usage&member=" + memberId + "&centre=Tzu%20Chi%20SEEN%20%40%20Nanyang");
    expect(result.status()).toBe(400);
    expect((await result.json()).error).toContain("10,000");
  } finally {
    await db.begin(async tx => {
      await tx`DELETE FROM project_records WHERE project = 'april' AND member_id = ${memberId}`;
      await tx`DELETE FROM seniors WHERE project = 'april' AND member_id = ${memberId}`;
    });
    await db.end();
  }
});
