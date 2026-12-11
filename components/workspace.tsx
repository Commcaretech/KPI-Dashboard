"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Activity, ArrowDownToLine, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, ClipboardList, Database, FileSpreadsheet, HeartPulse, History, Maximize, Moon, Printer, RotateCcw, Settings2, SlidersHorizontal, Sun, Upload, X } from "lucide-react";
import type { DashboardData } from "@/lib/db";
import { emptyScope, fmtDay, fmtInt, projectInfo, projects, reportingLabel, type Project, type Scope } from "@/lib/model";
import { Additional, DeepDive, ExecutiveMetrics, FundingDataQuality, Insights, OfficialPerformance, PrimaryAnalysis, ProjectIntro } from "./overview";
import { Modal } from "./charts";
import { DataManagement, Records, Settings } from "./staff";
import { api } from "@/lib/client-api";

const toolLabels = { data: "Data Management", records: "Assessment Records", settings: "Methodology Settings" };
type ProjectTool = keyof typeof toolLabels;
const params = (scope: Scope) => new URLSearchParams(Object.entries(scope).filter(([,value]) => !!value).sort(([a],[b]) => a.localeCompare(b)));
const getKey = (project: Project,scope: Scope) => project + params(scope).toString();
const slides = [
  { project:"april", title:"Executive Overview" }, { project:"april", title:"Risk Validation & Assessment Analysis" },
  { project:"lharmoni", title:"Executive Overview" }, { project:"lharmoni", title:"Health Outcomes & Programme Analysis" },
] as const;
const validScopes = (scope: Scope) => !scope.from || !scope.to || scope.from <= scope.to;

export function Workspace({initial,canManage,preview}: {initial:DashboardData;canManage:boolean;preview:boolean}) {
  const [project,setProject] = useState(initial.project);
  const [scope,setScope] = useState<Scope>(emptyScope);
  const [tool,setTool] = useState<ProjectTool | null>(null);
  const [data,setData] = useState(initial);
  const [busy,setBusy] = useState(false);
  const [failure,setFailure] = useState("");
  const [revision,refresh] = useState(0);
  const [dark,setDark] = useState(false);
  const [slide,setSlide] = useState<number|null>(null);
  const [exportOpen,setExportOpen] = useState(false);
  const [both,setBoth] = useState(false);
  const [exportBusy,setExportBusy] = useState(false);
  const [exportError,setExportError] = useState("");
  const [backfillBusy,setBackfillBusy] = useState(false);
  const [backfillNote,setBackfillNote] = useState("");
  async function backfillCentres() {
    setBackfillBusy(true); setBackfillNote("");
    try {
      const result = await api<{ exports: number; updated: number; centres: { centre: string; entries: number; members: number }[] }>("backfill-attendance-centres", "lharmoni", { method: "POST" });
      setBackfillNote(result.updated
        ? `Centre breakdown fixed on ${result.updated} export${result.updated === 1 ? "" : "s"}: ${result.centres.map(c => `${c.centre}: ${fmtInt(c.entries)} entries · ${fmtInt(c.members)} attendees`).join(" · ")}. The centre filter still needs a registry import — see Data Management.`
        : "Centre breakdown is already up to date. The centre filter still needs a registry import — see Data Management.");
      invalidateData();
    } catch (error) { setBackfillNote(error instanceof Error ? error.message : "The centre breakdown could not be fixed."); }
    setBackfillBusy(false);
  }
  const [printData,setPrintData] = useState<DashboardData[]|null>(null);
  const [menu,setMenu] = useState(false);
  const toolPanel = useRef<HTMLElement>(null);
  const importButton = useRef<HTMLButtonElement>(null);
  const cache = useRef(new Map([[getKey(initial.project,{}),initial]]));
  const current = slide === null ? project : slides[slide].project;
  const activeScope = current === project ? scope : emptyScope;

  useEffect(() => {
    if (localStorage.getItem("aac-theme") === "dark") queueMicrotask(() => setDark(true));
  },[]);
  useEffect(() => { document.documentElement.dataset.theme = dark ? "dark" : "light"; },[dark]);
  useEffect(() => {
    if (tool) toolPanel.current?.focus();
  },[tool]);
  useEffect(() => {
    const abort = new AbortController();
    const key = getKey(current,activeScope);
    const saved = cache.current.get(key);
    Promise.resolve().then(() => {
      if (abort.signal.aborted) return;
      setFailure("");
      if (saved) { setData(saved);setBusy(false);return; }
      if (!validScopes(activeScope)) {setBusy(false);setFailure("The start date must precede the end date.");return;}
      setBusy(true);
      api<DashboardData>("dashboard",current,{signal:abort.signal},params(activeScope)).then(result => {
        if (abort.signal.aborted) return;
        cache.current.set(key,result);
        setData(result);
        setBusy(false);
      }).catch((error: Error) => {
        if (abort.signal.aborted) return;
        setFailure(error.message);setBusy(false);
      });
    });
    return () => abort.abort();
  },[current,activeScope,revision]);
  function changeProject(next: Project) {
    if (next === project) return;
    setProject(next);setScope(emptyScope);setMenu(false);setTool(null);
  }
  function openTool(next: ProjectTool) {
    setMenu(false);
    if (tool === next) toolPanel.current?.focus();
    else setTool(next);
  }
  function closeTool() {
    setTool(null);
    importButton.current?.focus();
  }
  function changeScope(key: keyof Scope, value: string) { setScope(previous => ({ ...previous, [key]: value })); }
  function invalidateData() { cache.current.clear();refresh(value => value + 1); }
  function move(direction: number) {
    setSlide(index => {
      if (index === null) return index;
      return (index + direction + slides.length) % slides.length;
    });
  }
  function exit() {
    setSlide(null);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  }
  useEffect(() => {
    if (slide === null) return;
    const keyboard = (event: KeyboardEvent) => {
      if (document.querySelector("dialog[open]") || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "Escape") {
        setSlide(null);
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      }
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        setSlide(index => {
          if (index === null) return index;
          return (index + (event.key === "ArrowLeft" ? -1 : 1) + slides.length) % slides.length;
        });
      }
    };
    const fullscreen = () => { if (!document.fullscreenElement) setSlide(null); };
    window.addEventListener("keydown",keyboard);
    document.addEventListener("fullscreenchange",fullscreen);
    return () => {window.removeEventListener("keydown",keyboard);document.removeEventListener("fullscreenchange",fullscreen);};
  },[slide]);
  function present() {
    setMenu(false);
    setSlide(project === "april" ? 0 : 2);
    void document.documentElement.requestFullscreen?.().catch(() => {});
  }
  async function exportReport(format: "pdf" | "excel" | "print") {
    setExportBusy(true);setExportError("");
    try {
      const requested = both ? projects : [project];
      const reports = await Promise.all(requested.map(item => {
        const exportScope = item === project ? scope : { from:scope.from, to:scope.to };
        return cache.current.get(getKey(item,exportScope)) ?? api<DashboardData>("dashboard",item,undefined,params(exportScope));
      }));
      if (format === "print") {
        setExportOpen(false);setPrintData(reports);
        await new Promise(resolve => setTimeout(resolve,350));
        window.print();setPrintData(null);
      } else {
        const { downloadReport } = await import("./reports");
        await downloadReport(format,reports);
      }
    } catch (error) {
      setExportError(error instanceof Error ? error.message : "Report generation failed.");
    } finally { setExportBusy(false); }
  }

  const ready = !busy && !failure && data.project === current && getKey(current,data.scope) === getKey(current,activeScope);
  const slideData = slide !== null && ready ? data : null;
  const themeButton = <button type="button" className="icon-button theme-button" onClick={() => {localStorage.setItem("aac-theme",dark ? "light" : "dark");setDark(!dark);}} aria-label="Toggle light and dark mode" aria-pressed={dark} title={dark ? "Switch to light mode" : "Switch to dark mode"} suppressHydrationWarning>{dark ? <Sun size={17}/> : <Moon size={17}/>}</button>;
  const unavailable = <div className="panel fetch-state" role={failure ? "alert" : "status"}>{failure || "Loading project dashboard…"}
    {failure && validScopes(activeScope) && <button className="button" onClick={invalidateData}>Retry</button>}</div>;
  return <div className={"workspace " + current}>
    <div className="app-screen">
    {slide !== null ? <main className="presentation">
      <header className="presentation-head"><div>{slideData && <span className="eyebrow">{projectInfo[slideData.project].name} · {reportingLabel(slideData.scope)}</span>}<h1>{slides[slide].title}</h1></div>
        <div className="header-actions">{themeButton}<button className="button" onClick={exit}><X size={16}/> Exit</button></div></header>
      <div className="presentation-body" key={slide}>{slideData ? slide % 2 === 0 ?
        <><ExecutiveMetrics data={slideData}/><OfficialPerformance data={slideData}/><PrimaryAnalysis data={slideData}/><Insights data={slideData}/></> :
        <DeepDive data={slideData}/> : unavailable}</div>
      <footer className="presentation-footer"><button className="button" onClick={() => move(-1)}><ChevronLeft size={16}/> Previous</button>
        <span>Page {slide + 1} of {slides.length}</span>
        <button className="button" onClick={() => move(1)}>Next <ChevronRight size={16}/></button></footer>
    </main> : <>
      <header className="masthead"><div className="shell masthead-inner">
        <Link className="brand" href="/"><span className="brand-icon"><Activity size={23} strokeWidth={2}/></span><span>
          <strong>AAC Project Outcomes Dashboard</strong><small>Buddhist Compassion Relief Tzu Chi Foundation (Singapore)</small>
        </span></Link>
        <div className="header-actions">{themeButton}<button className="button header-text" onClick={present}><Maximize size={15}/> <span>Present</span></button>
          <button className="button header-text" onClick={() => setExportOpen(true)}><ArrowDownToLine size={16}/> <span>Export report</span></button>
          <button ref={importButton} className="button primary header-import" aria-expanded={tool === "data"}
            aria-controls={tool === "data" ? "project-tools" : undefined} onClick={() => openTool("data")}><Upload size={15}/> Import data</button></div>
      </div></header>
      <nav className="nav-bar" aria-label="Project and workspace navigation"><div className="shell nav-inner">
        <div className="project-tabs">{projects.map(item => <button key={item} aria-current={item === project ? "page" : undefined}
          data-current={item === project} className={"project-tab tab-" + item} onClick={() => {changeProject(item);setTool(null);setMenu(false);}}>
          {item === "april" ? <Activity size={16}/> : <HeartPulse size={16}/>} {projectInfo[item].name}
        </button>)}</div>
        <div className="nav-menu">
          <button className="button menu-button" aria-expanded={menu} onClick={() => setMenu(!menu)}><SlidersHorizontal size={15}/> <span>Workspace</span><ChevronDown size={13}/></button>
          {menu && <><button className="dismiss-menu" aria-label="Dismiss workspace menu" onClick={() => setMenu(false)}/><div className="menu-panel">
            {canManage && <><button onClick={() => openTool("data")}><Database size={16}/> Data Management</button>
              <button onClick={() => openTool("records")}><ClipboardList size={16}/> Assessment Records</button>
              <button onClick={() => openTool("settings")}><Settings2 size={16}/> Settings</button></>}
            <button onClick={present}><Maximize size={16}/> Presentation Mode</button>
          </div></>}
        </div>
      </div></nav>
      <main className="shell main-content">
        <ProjectIntro project={project}/>
        {tool && <section className="project-tools" id="project-tools" aria-labelledby="project-tools-title" ref={toolPanel} tabIndex={-1}>
          <div className="panel-heading">
            <h2 id="project-tools-title">{toolLabels[tool]}</h2>
            <button type="button" className="button" onClick={closeTool}><X size={15}/> Close project tools</button>
          </div>
          {canManage ? <div key={project + tool}>
            {tool === "data" && <DataManagement project={project} changed={invalidateData}/>}
            {tool === "records" && <Records project={project} scope={scope} changed={invalidateData}/>}
            {tool === "settings" && <Settings project={project} changed={invalidateData}/>}
          </div> : <div className="panel staff-panel"><p>Imports are disabled on this deployment.</p></div>}
        </section>}
        <div className="filter-bar">
          <div className="filter-wrap">
            <div className="filter-caption"><CalendarDays size={16}/><span>Reporting period</span></div>
            <div className="date-range"><input aria-label="Reporting period start" type="date" value={scope.from ?? ""} onChange={event => changeScope("from",event.target.value)}/>
              <span>to</span><input aria-label="Reporting period end" type="date" value={scope.to ?? ""} onChange={event => changeScope("to",event.target.value)}/></div>
            <select aria-label="Centre" value={scope.centre ?? ""} onChange={event => changeScope("centre",event.target.value)}>
              <option value="">All centres</option>{(data.project === project ? data.filters.centres : []).map(value => <option key={value}>{value}</option>)}
            </select>
            <select aria-label="Project cohort" value={scope.cohort ?? ""} onChange={event => changeScope("cohort",event.target.value)}>
              <option value="">All cohorts</option>{(data.project === project ? data.filters.cohorts : []).map(value => <option key={value}>{value}</option>)}
            </select>
            <button className="text-button reset" onClick={() => setScope(emptyScope)}><RotateCcw size={13}/> Reset</button>
          </div>
          <div className="filter-meta"><span><CalendarDays size={14}/> {reportingLabel(scope)}</span><span><History size={14}/> {data.project === project && data.lastUpdate ? "Updated " + fmtDay(data.lastUpdate) : "No imports yet"}</span></div>
        </div>
        {ready ? <div className="dashboard-content" key={project}>
          <ExecutiveMetrics data={data}/>
          {project === "lharmoni" && (data.attendanceExport || canManage) && <section className="panel staff-panel">
            <div className="panel-heading">
              <div><h2>Attendance export</h2><p>{data.attendanceExport ? "Latest workbook · Imported " + fmtDay(data.attendanceExport.importedAt) + (data.attendanceExport.dateFrom && data.attendanceExport.dateTo ? " · Covers " + fmtDay(data.attendanceExport.dateFrom) + " – " + fmtDay(data.attendanceExport.dateTo) : " · Date range not recorded") : "Import the Member Attendances workbook to view its totals."}</p></div>
              {canManage && <button className="button" onClick={() => openTool("data")}><Database size={15}/> Import attendance data</button>}
            </div>
            {data.attendanceExport && <>
              <p>{fmtInt(data.attendanceExport.rows)} source rows · {fmtInt(data.attendanceExport.members)} unique attendees · {fmtInt(data.attendanceExport.metAap)} marked as meeting the AAP KPI</p>
              {data.attendanceExport.centres?.length ? <p>{data.attendanceExport.centres.map(c => `${c.centre}: ${fmtInt(c.entries)} entries · ${fmtInt(c.members)} attendees`).join(" · ")}</p> :
                <p>Exports imported before 10 Dec 2026 have no centre breakdown — the centre was stored per row but never summarised. Use “Fix centre breakdown” to recompute it from the stored rows; no re-upload needed. The centre filter needs a registry import as well.</p>}
              {canManage && <p><button className="button" disabled={backfillBusy} onClick={() => void backfillCentres()}>Fix centre breakdown</button> {backfillNote && <span role="status">{backfillNote}</span>}</p>}
              <p>Attendance totals only. Workbook totals cover the full export and the AAP flag is shown as supplied. The programme participation funding KPI uses qualifying, dated participation records — this export has no per-row dates, so its date range is a label for the whole file, not session dates.</p>
            </>}
          </section>}
          <FundingDataQuality data={data}/><OfficialPerformance data={data}/><PrimaryAnalysis data={data}/><Insights data={data}/><Additional data={data}/>
        </div> : unavailable}
        <footer className="footer"><span><Activity size={14}/> AAC Project Outcomes Dashboard</span><span>{preview && <><CircleHelp size={14}/> Preview · Empty data</>}</span></footer>
      </main>
    </>}
    {exportOpen && <Modal title="Export executive report" onClose={() => {if (!exportBusy)setExportOpen(false);}}>
      <div className="export-options"><p>Includes funding KPIs, charts, methodology status and management insights.</p>
        <label className="checkbox"><input type="checkbox" checked={both} onChange={event => setBoth(event.target.checked)}/> Include both projects</label>
        {both && <p>The second project uses the same dates across all centres and cohorts.</p>}
        <button className="button primary" disabled={exportBusy} onClick={() => void exportReport("pdf")}><ArrowDownToLine size={16}/> Executive PDF</button>
        <button className="button" disabled={exportBusy} onClick={() => void exportReport("excel")}><FileSpreadsheet size={16}/> Aggregated Excel</button>
        <button className="button" disabled={exportBusy} onClick={() => void exportReport("print")}><Printer size={16}/> Printable dashboard</button>
        {exportBusy && <p role="status">Preparing the report…</p>}{exportError && <p className="error" role="alert">{exportError}</p>}
      </div>
    </Modal>}
    </div>
    {printData && <div className="print-output">{printData.map(report => <section key={report.project} className={"print-project " + report.project}>
      <h1>{projectInfo[report.project].name}</h1><p>AAC Project Outcomes Dashboard · {reportingLabel(report.scope)} · Generated {fmtDay(new Date().toISOString())}</p>
      <ExecutiveMetrics data={report}/><OfficialPerformance data={report}/><PrimaryAnalysis data={report}/><Insights data={report}/>
      {report.kpis.map(kpi => <p key={kpi.id}>{kpi.label} · {kpi.approval === "approved" ? "Approved" : "Awaiting approval"} · {kpi.limitations}</p>)}
    </section>)}</div>}
  </div>;
}

