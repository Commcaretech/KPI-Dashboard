# AAC Project Outcomes Dashboard

A management dashboard for Project APRIL and Project L’Harmoni at Buddhist Compassion Relief Tzu Chi Foundation (Singapore). Each project has its own funding KPIs, assessments, operational records and reports. The application starts empty.

## Run locally

Use Node.js 22 or later. Run `npm install` and `npm run dev`, then open http://localhost:3000. Both dashboards open directly. Without a database, the app shows an empty, read-only preview.

1. Copy `.env.example` to `.env.local`.
2. Set `DATABASE_URL` to a PostgreSQL connection string. For Neon, use its pooled URL for the app. Optionally set `DIRECT_DATABASE_URL` for migrations.
3. Run `npm run migrate` to apply [db/001_initial.sql](db/001_initial.sql), [db/002_lharmoni_attendance.sql](db/002_lharmoni_attendance.sql) and [db/003_import_provenance.sql](db/003_import_provenance.sql). The same files can be run in the Neon SQL Editor, in order.
4. Staff tools are available on the single dashboard whenever a database is configured — there is no public/private split and no login. **Warning: anyone who can open the URL can import, edit, delete and change methodology.** Do not deploy this to a public URL without adding access controls separately; Bond chose a single page on 10 Dec 2026, accepting that consequence.

Use `npm.cmd` in Windows PowerShell if script execution policy blocks `npm`.

## Staff tools and maintenance

- The default workspace provides aggregate dashboards and executive reports for both projects.
- With a database configured, everyone who can reach the deployment can manage both projects, including imports, assessment records, record exports and methodology. There is no login and no private-workspace gate — see the warning in "Run locally" above.
- New audit entries identify the workspace actor. Existing entries retain the original actor names.
- Record changes retain an audit entry. Imports keep transactional run history. Original AI predictions are retained and cannot be edited through the app. Staff assessments link to a specific prediction and store their own result.
- Records and whole import runs can be deleted from Assessment Records and Import history, with a confirmation step and an audit-log entry. A senior with linked records, and a prediction with linked staff validations, cannot be deleted until those links are removed first. Runs imported before the delete-support migration can only be removed record by record.
- Saved records can be reviewed, added or corrected under **Workspace → Assessment Records**. Manual entry uses the same validation as import: Member IDs must already exist in the project's senior registry, record dates cannot be in the future, Member ID is fixed on saved records, and original AI predictions are immutable — correct a prediction by adding a new dated prediction. Manual entry covers **all** datasets: APRIL registry seniors, onboarding, AI risk predictions, staff risk validations, assessment records (SPPB, MMSE, GDS only), outcome study enrolment and APRIL tool usage, as well as the L'Harmoni datasets.
- Project membership uses the exact Member ID. Preserve leading zeros by formatting Excel ID cells as text. Centres are only **Nanyang** and **Bukit Batok** — centre strings such as "Tzu Chi SEEN @ Nanyang" are mapped to those at import, and unknown centres are rejected.

## Import project records

Each project dashboard contains its own reporting, Data Management, Assessment Records and Methodology Settings. **Import data** in the header expands Data Management on the current project dashboard. **Close project tools** collapses the panel.

For the nine-column Member Attendances export, select **Project L’Harmoni → Import attendance data** or **Workspace → Data Management** and use **Import L’Harmoni attendance export**. Run `npm run migrate` on the target database first to apply [db/002_lharmoni_attendance.sql](db/002_lharmoni_attendance.sql) and [db/003_import_provenance.sql](db/003_import_provenance.sql). The attendance export is totals only — it never feeds the participation funding KPI, which needs qualifying dated participation records. Its centre breakdown is computed at import; exports imported before 10 Dec 2026 stored none, so use **Fix centre breakdown** on the Attendance export panel to recompute it from the stored rows (no re-upload). The centre *filter* reads the senior registry, not the attendance export — import the L’Harmoni registry (Member ID + Centre) for Nanyang / Bukit Batok to appear there. A registry built from the attendance workbook has one row per Member ID, centre by majority of that member’s entries (ties: first centre seen); members attending at both centres are assigned to their majority centre, so the registry centre is an approximation for those 20 members, not a per-row fact.

Open **Workspace → Data Management** in the relevant project. Choose a dataset and use the optional Excel template to review expected fields and accepted values. The importer reads the first worksheet of an .xlsx workbook or an UTF-8 .csv file. Use at most 10,000 data rows and 3 MB per file. Map the column headings, preview the file, download the issue list if needed, and confirm the eligible rows. The app revalidates in a transaction at confirmation. The failed-row download includes source row numbers, mapped source fields and validation messages. Identical rows are skipped and conflicting records require a manual correction.

Import the senior registry first in each project. Select Tzu Chi SEEN @ Nanyang or Tzu Chi SEEN @ Bukit Batok. Location names such as Nanyang are accepted and stored under the canonical centre. Cohort choices come from study enrolments. Import predictions before staff validations. Use consistent identifiers for programme sessions and predictions. APRIL onboarding needs a qualifying flag. L’Harmoni participation accepts qualifying attendance and separate attendance statuses. When the approved method requires a minimum number of distinct sessions, provide session IDs. Saved records can be reviewed, added, corrected or deleted under **Workspace → Assessment Records**. The **Delete import** action in Import history removes records created by the selected run and records the operation in the audit log. Delete dependent records or runs first. Runs from before migration 003 lack reliable row provenance and cannot be rolled back as a batch. Original predictions can be corrected by a new dated prediction or removed through an audited rollback of their source batch.

## Funding KPIs and methodology

All four funding KPIs are cumulative to the current date in Singapore and include all centres and cohorts. Targets in the table are starting values. Workspace Settings records project-specific targets, approval definitions, effective dates and versions. Reporting dates, centre and cohort filter the operational displays. Study cohort size of approximately 300 is a monitoring reference.

| KPI | Target | Calculation |
| --- | --- | --- |
| APRIL Senior Onboarding | 1,000 seniors | Distinct Member IDs with qualifying onboarding records, shown as a count and share of target. |
| APRIL Risk Identification Validation | 80% | Confirmed at-risk seniors divided by unique flagged seniors with eligible completed reviews. Use the latest prediction per senior and the latest linked staff review. Both rules use record date and a deterministic record-ID tie-breaker. Completed reviews determine at-risk status independently of tier agreement. |
| L’Harmoni Programme Participation | 1,000 seniors | Distinct Member IDs with qualifying attended records, subject to the configured minimum number of distinct sessions when applicable. |
| L’Harmoni Health Outcome Achievement | 60% (confirmed by Bond, 10 Dec 2026) | Eligible outcome-study seniors who meet the configured improvement or maintenance criteria divided by eligible study seniors with the required comparable assessments. One outcome per senior. Only Member IDs already imported into the dashboard are counted; Member IDs not in the dashboard are ignored. |

Targets are set through versioned Settings, not in code. The L’Harmoni health outcome target is 60%, confirmed by Bond on 10 Dec 2026 — the live dashboard previously showed 80%, which was wrong and is not used. No funding weights are used in this dashboard; the 30% / 70% weights shown on the live dashboard are ignored and must not be re-added without a funding-team decision.

Administrators use **Workspace → Settings** to record approved definitions and versioned calculation settings, including the four funding targets and who approved them. Each project starts with its definitions pending. The app can show provisional values when it has enough records and rules, but a KPI is never shown as funding-ready while its definition is pending — provisional results are labelled "Provisional — definition pending" on the dashboard. Risk validation excludes inconclusive reviews provisionally until their treatment is configured. Pending staff reviews are always excluded. A generic evidence note flags risk validation denominators below 30 for management interpretation. It carries no clinical meaning.

Configure the health outcome domains, whether all require comparable pairs, the mixed-outcome rule, the annual date window and the direction-adjusted improvement and decline thresholds. A change between the two thresholds is shown as maintained. The earliest valid baseline is paired with the first eligible same-version year-one follow-up. A year-one result must follow baseline and fall within the configured window. GDS can describe emotional well-being on the supplementary chart and is excluded from the funding KPI. The app supports MMSE-30, SPPB-12, GDS-15 and GDS-30 only. Combined descriptive results are withheld when assessment versions differ. Attendance and outcome changes are observational.

## Reports and presentation

The header supports light and dark modes, four manual presentation pages when both projects are accessible, and the export menu. Executive PDF, browser print and aggregate Excel can cover one or both projects. Chart panels support PNG export and table views. Executive reports contain aggregate results only. Staff record CSV downloads are separately scoped, audited and capped at 10,000 records.

## Pre-import deployment review

The 10 December 2026 public check found a 60% health target, SPPB/MMSE/GDS instruments, zero records and HTTP 403 for the staff history endpoint. An earlier review reported 80%, MoCA/IADL, different executive cards and 30%/70% funding weights. The reviewed dashboard uses Outcome Study Cohort and Annual Follow-up Completion cards. Health funding methodology is defined in Settings and GDS is supplementary. Earlier reported weights and instruments have no supporting definition in this repo. Record the funding team’s confirmed health target and reference in Settings to clear the dashboard blocker.

When reviewing a later Vercel deployment, compare the dashboard API’s `X-AAC-Revision` header (when Vercel supplies a Git SHA) with the reviewed commit. Verify the staff controls and synthetic imports on an access-restricted deployment. Note the dashboard has no login: anyone who can open the URL can use the staff controls, so keep deployments access-restricted. Run all three SQL migrations before testing a database-backed workspace. Behavioural checks on the live site do not establish its deployed Git revision.

## Deploy on Vercel

1. Create an organisation-managed PostgreSQL database and apply all three migrations with `npm run migrate`.
2. Import the repository into Vercel with the root directory set to the folder containing `package.json` and [vercel.json](vercel.json). The configuration selects the Next.js framework preset, runs `npm run build`, and uses the framework's default output directory. For an existing Vercel project, select **Next.js** under **Framework Preset** and turn off any **Output Directory** override. Set `DATABASE_URL` as a server-side environment variable for the relevant environment. Keep the production database connection out of preview deployments unless explicitly required.
3. For staff tools, note there is no login and no private-workspace gate: anyone who can open the deployment URL can import, edit, delete and change methodology. Add hosting or network access controls (for example Vercel Deployment Protection) before deploying anywhere that is not meant to be open to all staff. Do not rely on the dashboard itself to restrict access.
4. Deploy and verify dashboards and reports. Test imports and record access on a separate deployment with synthetic data before entering real records.
5. Have the organisation confirm access, hosting region, retention, backup and data-handling policies before entering real assessment records. Keep credentials out of version control.

## Verification and operating limits

Run `npm run lint`, `npm run typecheck`, `npm test` and `npm run build`. For browser tests, run `npx playwright install chromium` and `npx playwright test`. Set `TEST_BROWSER_CHANNEL=msedge` to test with a locally installed Edge browser. Browser tests use the empty preview by default. For the database-backed suite,

The calculation model runs on the server and caches aggregate responses for five minutes with immediate project invalidation after imports and edits. The database filters records by project and paginates detailed views. The calculation layer still reads the requested project's source rows on a cache miss. Very large production datasets may need SQL pre-aggregation.

