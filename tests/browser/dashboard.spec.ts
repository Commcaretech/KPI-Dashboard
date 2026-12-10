import { test, expect } from "@playwright/test";

test.skip(!!process.env.TEST_DATABASE,"Run these checks against the empty preview.");
test.setTimeout(120_000);

test("the default workspace opens directly and keeps staff endpoints disabled", async ({page}) => {
  await page.goto("/");
  await expect(page.getByRole("heading",{name:"Project APRIL",exact:true})).toBeVisible();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await page.getByRole("button",{name:"Workspace"}).click();
  await expect(page.getByRole("button",{name:"Data Management"})).toHaveCount(0);
  await page.getByRole("button",{name:"Dismiss workspace menu"}).click();
  await page.getByRole("button",{name:"Import data",exact:true}).click();
  await expect(page.getByRole("region",{name:"Data Management"})).toContainText("Imports are disabled on this deployment.");
  await expect(page.getByRole("heading",{name:"Project APRIL",exact:true})).toBeVisible();
  await expect(page.getByRole("heading",{name:"Official KPI Performance"})).toBeAttached();
  await expect(page.locator('input[type="file"]')).toHaveCount(0);
  await page.getByRole("button",{name:"Close project tools"}).click();
  await expect(page.getByRole("region",{name:"Data Management"})).toHaveCount(0);
  expect((await page.request.get("/api/dashboard?project=lharmoni")).status()).toBe(200);
  for (const action of ["records","record-export","history","settings"]) {
    expect((await page.request.get("/api/" + action + "?project=april")).status()).toBe(403);
  }
  for (const action of ["record","columns","preview","import","settings"]) {
    expect((await page.request.post("/api/" + action + "?project=april")).status()).toBe(403);
  }
  expect((await page.request.post("/api/signin")).status()).toBe(404);
  expect((await page.request.post("/api/signout")).status()).toBe(404);
});

test("empty executive dashboard, filters, themes, presentation and PDF", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.setViewportSize({width:1920,height:1080});
  await page.goto("/");
  await expect(page.getByRole("heading",{name:"Project APRIL",exact:true})).toBeVisible();
  await expect(page.getByRole("heading",{name:"Official KPI Performance"})).toBeVisible();
  await expect(page.getByRole("heading",{name:"Risk Tier Validation"})).toBeVisible();
  await expect(page.getByRole("heading",{name:"Management Insights"})).toBeVisible();
  await expect(page.getByText("No data available",{exact:true})).toHaveCount(2);
  await page.getByRole("button",{name:"Methodology for Risk Identification Validation"}).click();
  await expect(page.getByRole("dialog")).toContainText("80%");
  await page.keyboard.press("Escape");
  await page.getByLabel("Reporting period end").fill("2026-12-08");
  await expect(page.getByText("Through 8 Dec 2026",{exact:true})).toBeVisible();
  await page.getByLabel("Reporting period start").fill("2025-01-01");
  await expect(page.getByText("Cumulative results across the entire project")).toBeVisible({timeout:30_000});
  await page.getByRole("button",{name:"Reset",exact:true}).click();
  await expect(page.getByText("All dates",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Toggle light and dark mode"}).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme","dark");
  await page.getByRole("button",{name:"Project L’Harmoni",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Health Outcome Comparison"})).toBeVisible();
  await page.getByRole("button",{name:"Present",exact:true}).click();
  await expect(page.getByText("Page 3 of 4")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("heading",{name:"Health Outcomes & Programme Analysis"})).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button",{name:"Present",exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Export report",exact:true}).click();
  await page.getByRole("checkbox",{name:"Include both projects"}).check();
  const download = page.waitForEvent("download");
  await page.getByRole("button",{name:"Executive PDF"}).click();
  expect((await download).suggestedFilename()).toMatch(/^aac-outcomes-.*\.pdf$/);
  expect(errors).toEqual([]);
});

test("mobile dashboard fits the viewport", async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await page.goto("/");
  await expect(page.getByRole("heading",{name:"Project APRIL",exact:true})).toBeVisible();
  await expect(page.getByRole("button",{name:"Import data",exact:true})).toBeVisible();
  const viewport = await page.evaluate(() => ({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));
  expect(viewport.scroll).toBeLessThanOrEqual(viewport.width);
});

test("each presentation header matches the project data on all four pages", async ({page}) => {
  await page.goto("/");
  await page.route("**/api/dashboard?project=lharmoni", async route => {
    await new Promise(resolve => setTimeout(resolve, 300));
    await route.continue();
  });
  await page.getByRole("button",{name:"Present",exact:true}).click();
  const slides = [
    ["Project APRIL","Seniors Onboarded"], ["Project APRIL","Risk Validation Breakdown"],
    ["Project L’Harmoni","Unique Programme Participants"], ["Project L’Harmoni","Assessment Score Comparison"],
  ];
  for (const [i,[project,body]] of slides.entries()) {
    await expect(page.getByText("Page " + (i+1) + " of 4",{exact:true})).toBeVisible();
    await expect(page.locator(".presentation-head")).toContainText(project);
    await expect(page.locator(".presentation-body").getByRole("heading",{name:body,exact:true})).toBeVisible();
    if (i < 3) await page.getByRole("button",{name:"Next",exact:true}).click();
  }
});
