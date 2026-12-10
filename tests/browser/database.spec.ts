import { test, expect } from "@playwright/test";
import writeWorkbook from "write-excel-file/node";
import { readSheet } from "read-excel-file/node";
import { readFile } from "node:fs/promises";
import { attendanceExportColumns } from "../../lib/attendance-export";

test.skip(!process.env.TEST_DATABASE,"Start the isolated PostgreSQL test server first.");
test.setTimeout(120_000);

test("L’Harmoni imports the nine-column attendance format without dates", async ({page}) => {
  await page.goto("/");
  await page.getByRole("button",{name:"Project L’Harmoni",exact:true}).click();
  await page.getByRole("button",{name:"Import attendance data"}).click();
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
});

test("the private workspace supports staff operations without signing in", async ({page}) => {
  await page.goto("/");
  await expect(page.getByRole("heading",{name:"Project APRIL",exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Workspace"}).click();
  await page.getByRole("button",{name:"Data Management"}).click();
  const excel = await writeWorkbook([["member_id","Centre"],["T-001","Synthetic Centre"]]).toBuffer();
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
});

test("the private workspace opens both projects and has no account routes",async ({page}) => {
  await page.goto("/");
  await expect(page.getByRole("heading",{name:"Project APRIL",exact:true})).toBeVisible();
  await expect(page.getByRole("button",{name:"Project L’Harmoni"})).toBeVisible();
  expect((await page.request.get("/api/records?project=april")).status()).toBe(200);
  expect((await page.request.post("/api/signin")).status()).toBe(404);
  expect((await page.request.post("/api/signout")).status()).toBe(404);
});
