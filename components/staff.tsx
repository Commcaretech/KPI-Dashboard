"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ArrowDownToLine, CheckCircle2, ChevronLeft, ChevronRight, FileSpreadsheet, History, Plus, Upload } from "lucide-react";
import { api, requestJson, saveFile } from "@/lib/client-api";
import { attendanceExportColumns, type AttendanceExportSummary } from "@/lib/attendance-export";
import { columnGuess, columns } from "@/lib/columns";
import type { ImportResult } from "@/lib/imports";
import { centres, datasetNames, defaultMethodology, fmtDay, fmtInt, instruments, projectDatasets, todaySingapore, type Dataset, type ImportDataset, type Methodology, type Project, type Row, type Scope } from "@/lib/model";
import { Modal } from "./charts";

type HistoryItem = {id:string;filename:string;dataset:ImportDataset | "attendance-export";imported_at:string;saved:number;failed:number;duplicates:number;rollback_supported:boolean;deleted_at:string | null};
type Preview = { counts:ImportResult["counts"]; token:string; sample:ImportResult["rows"]; failed:{line:number;status:string;errors:string[]}[] };
function message(error: unknown) { return error instanceof Error ? error.message : "Request failed."; }
function useResource<T>(project: Project, action: string, initial: T, query = "", revision = 0) {
  const [data,setData] = useState(initial);
  const [error,setError] = useState("");
  const [loading,setLoading] = useState(true);
  useEffect(() => {
    const abort = new AbortController();
    Promise.resolve().then(() => {
      if (abort.signal.aborted) return;
      setError("");setLoading(true);
      api<T>(action,project,{signal:abort.signal},new URLSearchParams(query))
        .then(result => {if (!abort.signal.aborted) setData(result);})
        .catch(error => {if (!abort.signal.aborted) setError(message(error));})
        .finally(() => {if (!abort.signal.aborted) setLoading(false);});
    });
    return () => abort.abort();
  },[project,action,query,revision]);
  return { data,error,loading };
}

export function DataManagement({ project, changed }: {project:Project;changed:()=>void}) {
  const [attendanceRevision,setAttendanceRevision] = useState(0);
  function refreshAttendance() { setAttendanceRevision(value => value + 1); changed(); }
  return <>
    {project === "lharmoni" && <AttendanceExportImport changed={refreshAttendance} revision={attendanceRevision}/>}
    <ProjectDataManagement project={project} changed={refreshAttendance} attendanceRevision={attendanceRevision}/>
  </>;
}

type AttendancePreview = AttendanceExportSummary & { token: string; sample: string[][]; duplicate: boolean };
type AttendancePage = { filename: string; importedAt: string; total: number; rows: string[][]; dateFrom?: string | null; dateTo?: string | null };

function AttendanceTable({ rows }: { rows: string[][] }) {
  return <div className="table-wrap"><table><thead><tr>{attendanceExportColumns.map(column => <th key={column}>{column}</th>)}</tr></thead>
    <tbody>{rows.map((row, i) => <tr key={i}>{row.map((value, j) => <td key={j}>{value || "—"}</td>)}</tr>)}</tbody>
  </table></div>;
}

function AttendanceExportImport({ changed, revision }: { changed: () => void; revision: number }) {
  const [file,setFile] = useState<File | null>(null);
  const [dateFrom,setDateFrom] = useState("");
  const [dateTo,setDateTo] = useState("");
  const [preview,setPreview] = useState<AttendancePreview | null>(null);
  const [busy,setBusy] = useState(false);
  const [status,setStatus] = useState("");
  const [error,setError] = useState("");
  const [page,setPage] = useState(0);
  const saved = useResource<AttendancePage | null>("lharmoni","attendance-export",null,"page=" + page,revision);
  async function upload(confirm: boolean) {
    if (!file) return;
    if (!dateFrom || !dateTo) { setError("Supply the period this workbook covers — the file has no dates. Enter a start and end date for the whole export."); return; }
    setBusy(true); setError(""); setStatus("");
    const body = new FormData();
    body.set("file",file);
    body.set("dateFrom",dateFrom);
    body.set("dateTo",dateTo);
    try {
      if (confirm && preview) {
        body.set("token",preview.token);
        const result = await api<{ duplicate: boolean }>("attendance-export","lharmoni",{method:"POST",body});
        setStatus(result.duplicate ? "This attendance export has already been imported." : "Attendance export imported.");
        setPreview(null); setPage(0); changed();
      } else {
        setPreview(await api<AttendancePreview>("attendance-export-preview","lharmoni",{method:"POST",body}));
      }
    } catch (error) { setError(message(error)); } finally { setBusy(false); }
  }
  return <section className="panel staff-panel attendance-import">
    <div className="panel-title"><span className="section-icon"><Upload size={17}/></span><div>
      <h2>Import L’Harmoni attendance export</h2>
      <p>Upload the Member Attendances workbook. All nine columns are retained, including the AAP count, AAP KPI flag and AAC centre. Attendance totals only — the programme participation funding KPI uses qualifying, dated participation records, not this export.</p>
    </div></div>
    <div className="form-grid two">
      <label>Export covers — start date<input type="date" value={dateFrom} onChange={event => {setDateFrom(event.target.value);setPreview(null);}} required/></label>
      <label>Export covers — end date<input type="date" value={dateTo} onChange={event => {setDateTo(event.target.value);setPreview(null);}} required/></label>
    </div>
    <p>The workbook has no dates, so supply the period it covers once, for the whole file. The range is shown on the dashboard as a label for the export — it is never used as per-row session dates.</p>
    <div className="button-row">
      <label>Attendance export<input type="file" accept=".xlsx,.csv" disabled={busy} onChange={event => {
        setFile(event.target.files?.[0] ?? null); setPreview(null); setStatus(""); setError("");
      }}/></label>
      <button className="button" disabled={!file || busy || !dateFrom || !dateTo} onClick={() => void upload(false)}>Preview attendance export</button>
    </div>
    {preview && <>
      <p>{fmtInt(preview.rows)} rows · {fmtInt(preview.members)} unique attendees · {fmtInt(preview.metAap)} marked as meeting the AAP KPI{preview.dateFrom && preview.dateTo ? ` · Covers ${fmtDay(preview.dateFrom)} – ${fmtDay(preview.dateTo)}` : ""}</p>
      {preview.centres?.length ? <p>{preview.centres.map(c => `${c.centre}: ${fmtInt(c.entries)} entries · ${fmtInt(c.members)} attendees`).join(" · ")}</p> : null}
      {(preview.conflictingAap > 0 || preview.missingMemberIds > 0) && <p>{fmtInt(preview.conflictingAap)} members with conflicting AAP flags · {fmtInt(preview.missingMemberIds)} rows missing Member ID</p>}
      <AttendanceTable rows={preview.sample}/>
      {preview.duplicate ? <p>This attendance export has already been imported.</p> :
        <div><button className="button primary" disabled={busy} onClick={() => void upload(true)}>Import attendance export</button></div>}
    </>}
    {status && <p role="status">{status}</p>}
    {(error || saved.error) && <p className="error" role="alert">{error || saved.error}</p>}
    {saved.data && <details className="detail-section"><summary>View imported attendance rows</summary>
      <div className="detail-content">
        <p>{saved.data.filename} · Imported {fmtDay(saved.data.importedAt)} · {fmtInt(saved.data.total)} rows{saved.data.dateFrom && saved.data.dateTo ? ` · Covers ${fmtDay(saved.data.dateFrom)} – ${fmtDay(saved.data.dateTo)}` : ""}</p>
        <AttendanceTable rows={saved.data.rows}/>
        <div className="button-row">
          <button className="button" onClick={() => setPage(page - 1)} disabled={page === 0 || saved.loading}>Previous 25</button>
          <button className="button" onClick={() => setPage(page + 1)} disabled={(page + 1) * 25 >= saved.data.total || saved.loading}>Next 25</button>
        </div>
      </div>
    </details>}
  </section>;
}

function ProjectDataManagement({ project, changed, attendanceRevision }: {project:Project;changed:()=>void;attendanceRevision:number}) {
  const [dataset,setDataset] = useState<ImportDataset>("registry");
  const [file,setFile] = useState<File|null>(null);
  const [headers,setHeaders] = useState<string[]>([]);
  const [mapping,setMapping] = useState<Record<string,string>>({});
  const [preview,setPreview] = useState<Preview|null>(null);
  const [confirmed,setConfirmed] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [revision,refresh] = useState(0);
  const { data:history, error:historyError } = useResource<HistoryItem[]>(project,"history",[],"",revision + attendanceRevision);
  const [deleteRun,setDeleteRun] = useState<HistoryItem | null>(null);
  const fields = columns[dataset];
  function reset() {setHeaders([]);setMapping({});setPreview(null);setConfirmed(false);setError("");}
  async function upload(action: "columns" | "preview" | "import") {
    if (!file) return;
    setBusy(true);setError("");
    const form = new FormData();
    form.set("file",file);form.set("dataset",dataset);form.set("mapping",JSON.stringify(mapping));
    if (action === "import" && preview) form.set("token",preview.token);
    try {
      if (action === "columns") {
        const result = await api<{headers:string[]}>("columns",project,{method:"POST",body:form});
        setHeaders(result.headers);setMapping(columnGuess(fields,result.headers));setPreview(null);setConfirmed(false);
      } else {
        setPreview(await api<Preview>(action,project,{method:"POST",body:form}));
        if (action === "import") {setConfirmed(true);changed();refresh(value => value+1);}
      }
    } catch (error) {setError(message(error));} finally {setBusy(false);}
  }
  async function template() {
    setError("");
    try {
      const { default:writeWorkbook } = await import("write-excel-file/browser");
      const help = fields.map(field => [field.label,field.required ? "Yes" : "Optional",
        field.choices?.join(", ") ?? (field.type === "date" ? "YYYY-MM-DD or Excel date" : field.type === "boolean" ? "Yes / No" : field.type === "number" ? "Numeric score" : "Text")]);
      const blob = await writeWorkbook([
        { sheet:"Import", data:[fields.map(field => ({value:field.label,fontWeight:"bold"}))], columns:fields.map(() => ({width:24})) },
        { sheet:"Field definitions", data:[["Field","Required","Accepted values"],...help], columns:[{width:24},{width:16},{width:70}] },
      ],{worker:false}).toBlob();
      saveFile(blob,project + "-" + dataset + "-template.xlsx");
    } catch (error) {setError(message(error));}
  }
  async function failedRows() {
    if (!preview || !file) return;
    setError("");
    try {
      let table: string[][];
      if (/\.xlsx$/i.test(file.name)) {
        const {readSheet} = await import("read-excel-file/browser");
        table = (await readSheet(file)).map(row => row.map(cell => cell instanceof Date ? cell.toISOString().slice(0,10) : String(cell ?? "")));
      } else {
        const {parse} = await import("csv-parse/browser/esm/sync");
        table = parse(await file.text(),{bom:true,skip_empty_lines:true,relax_column_count:true});
      }
      const sourceHeaders = table[0].map(header => header.trim());
      const indexes = fields.map(field => sourceHeaders.indexOf(mapping[field.key] || "////"));
      const escape = (value:string) => '"' + (/^\s*[=+\-@\t\r]/.test(value) ? "'" : "") + value.replaceAll('"','""') + '"';
      const rows = [["Source row","Status","Issues",...fields.map(field => field.label)], ...preview.failed.map(row =>
        [String(row.line),row.status,row.errors.join(" "),...indexes.map(index => table[row.line - 1]?.[index] ?? "")])];
      saveFile(new Blob([rows.map(row => row.map(escape).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"}),"import-issues.csv");
    } catch (error) {setError(message(error));}
  }

  return <div className="staff-grid">
    <section className="panel staff-panel"><div className="panel-title"><span className="section-icon"><Upload size={17}/></span><div><h2>Import project records</h2><p>Register Member IDs before uploading linked datasets.</p></div></div>
      <fieldset disabled={busy}><div className="form-grid two">
        <label>Dataset<select value={dataset} onChange={event => {setDataset(event.target.value as ImportDataset);setFile(null);reset();}}>
          {projectDatasets[project].map(key => <option key={key} value={key}>{datasetNames[key]}</option>)}
        </select></label>
        <label>File<input key={dataset} type="file" accept=".xlsx,.csv" onChange={event => {setFile(event.target.files?.[0] ?? null);reset();}}/></label>
        <button className="button" onClick={() => void template()}><FileSpreadsheet size={16}/> Excel template</button>
        <button className="button primary" onClick={() => void upload("columns")} disabled={!file}><Upload size={16}/> Read columns</button>
      </div></fieldset>
      {!!headers.length && <fieldset disabled={busy || confirmed}><legend>Map file columns</legend>
        <div className="form-grid two">{fields.map(field => <label key={field.key}>{field.label}{field.required ? " *" : ""}
          <select value={mapping[field.key] ?? ""} onChange={event => {setMapping({...mapping,[field.key]:event.target.value});setPreview(null);}}>
            <option value="">Select source column</option>{headers.map(header => <option key={header}>{header}</option>)}
          </select></label>)}</div>
        <button className="button primary" onClick={() => void upload("preview")}>Preview import</button>
      </fieldset>}
      {busy && <p role="status">Processing file…</p>}{error && <p className="error" role="alert">{error}</p>}
      {preview && <div className="preview-result">
        <h3>{confirmed ? "Import recorded" : "Validation preview"}</h3>
        <p>{preview.counts.ready} {confirmed ? "saved" : "ready"} · {preview.counts.duplicate} duplicates · {preview.counts.error} failed</p>
        <div className="table-wrap"><table><thead><tr><th>Row</th><th>Status</th><th>Member ID</th><th>Mapped data or issues</th></tr></thead><tbody>
          {preview.sample.map(item => <tr key={item.line}><td>{item.line}</td><td>{item.status}</td><td>{item.row?.memberId ?? "—"}</td>
            <td>{item.errors.length ? item.errors.join(" ") : Object.entries(item.row?.values ?? {}).map(([key,value]) => key + ": " + value).join(" · ")}</td></tr>)}
        </tbody></table></div>
        {preview.counts.ready + preview.counts.error + preview.counts.duplicate > 40 && <p>Showing the first 40 source rows.</p>}
        <div className="button-row">{!!preview.failed.length && <button className="button" onClick={() => void failedRows()}><ArrowDownToLine size={16}/> Download failed rows</button>}
          {!confirmed && <button className="button primary" disabled={busy} onClick={() => void upload("import")}><CheckCircle2 size={16}/>
            {preview.counts.ready ? "Confirm " + preview.counts.ready + " records" : "Record validation results"}</button>}
          {confirmed && <button className="button" onClick={reset}>Map another file</button>}
        </div>
      </div>}
    </section>
    <section className="panel staff-panel"><div className="panel-title"><span className="section-icon"><History size={17}/></span><div><h2>Import history</h2><p>Latest 100 runs for this project.</p></div></div>
      {historyError && <p className="error" role="alert">{historyError}</p>}
      {history.length ? <div className="table-wrap"><table><thead><tr><th>File and dataset</th><th>Results</th><th>Actions</th></tr></thead><tbody>
        {history.map(item => <tr key={item.id}><td><strong>{item.filename}</strong><br/>{item.dataset === "attendance-export" ? "L’Harmoni attendance export" : datasetNames[item.dataset]} · {fmtDay(item.imported_at)}</td>
          <td>{item.saved} saved · {item.failed} failed · {item.duplicates} duplicates</td><td>{item.deleted_at ? "Deleted" : item.rollback_supported ? <button className="text-button" onClick={() => setDeleteRun(item)}>Delete import</button> : "Legacy run"}</td></tr>)}
      </tbody></table></div> : <p>No import history.</p>}
      {deleteRun && <DeleteConfirmation action="delete-import" project={project} body={{id:deleteRun.id}} title="Delete import run" onClose={() => setDeleteRun(null)} onDeleted={() => {setDeleteRun(null); changed();}}>
        Remove the records created by {deleteRun.filename}. An audit entry will be kept.
      </DeleteConfirmation>}
    </section>
  </div>;
}

export function Records({ project, scope, changed }: {project:Project;scope:Scope;changed:()=>void}) {
  const [kind,setKind] = useState<Dataset>("assessment");
  const [member,setMember] = useState("");
  const [search,setSearch] = useState("");
  const [page,setPage] = useState(0);
  const [edit,setEdit] = useState<Row | "new" | null>(null);
  const [remove,setRemove] = useState<Row | null>(null);
  const [revision,refresh] = useState(0);
  const [downloadError,setDownloadError] = useState("");
  const [filters,setFilters] = useState(scope);
  const query = new URLSearchParams(Object.entries({...filters,kind,member:search,page:String(page)}).filter(([,value]) => !!value));
  const {data,error,loading} = useResource(project,"records",{rows:[] as Row[],more:false},query.toString(),revision);
  async function download() {
    setDownloadError("");
    const exportQuery = new URLSearchParams(query);
    exportQuery.set("project",project);
    try {
      const response = await fetch("/api/record-export?" + exportQuery,{cache:"no-store"});
      if (!response.ok) throw new Error((await response.json()).error ?? "Export failed.");
      saveFile(await response.blob(),project+"-"+kind+"-filtered.csv");
    } catch (error) {setDownloadError(message(error));}
  }
  return <section className="panel staff-panel">
    <div className="panel-heading"><div><h2>Project records</h2><p>Add, edit, delete and export records. Anyone who can open this page can do all of these — there is no login.</p></div>
      <button className="button primary" onClick={() => setEdit("new")}><Plus size={16}/> Add record</button></div>
    <form className="records-filter" onSubmit={event => {event.preventDefault();setSearch(member.trim());setPage(0);}}>
      <label>Dataset<select value={kind} onChange={event => {setKind(event.target.value as Dataset);setPage(0);}}>
        {projectDatasets[project].filter(key => key !== "baseline" && key !== "followup").map(key => <option key={key} value={key}>{datasetNames[key]}</option>)}</select></label>
      <label>Member ID<input value={member} onChange={event => setMember(event.target.value)} placeholder="Exact Member ID"/></label>
      <label>From<input type="date" value={filters.from ?? ""} onChange={event => {setFilters({...filters,from:event.target.value});setPage(0);}}/></label>
      <label>Through<input type="date" value={filters.to ?? ""} onChange={event => {setFilters({...filters,to:event.target.value});setPage(0);}}/></label>
      <button className="button" type="submit">Search</button>
      <button className="button" type="button" onClick={() => {setFilters({});setMember("");setSearch("");setPage(0);}}>Reset</button>
      <button className="button" type="button" onClick={() => void download()}><ArrowDownToLine size={16}/> Export filtered records</button>
    </form>
    {(filters.centre || filters.cohort) && <p>Dashboard filters applied: {[filters.centre,filters.cohort].filter(Boolean).join(" · ")}</p>}
    {(error || downloadError) && <p className="error" role="alert">{error || downloadError}</p>}
    {loading ? <p role="status">Loading records…</p> : !data.rows.length ? <p>No matching records.</p> :
      <div className="table-wrap"><table><thead><tr><th>Record ID</th><th>Member ID</th><th>Date</th><th>Details</th><th>Action</th></tr></thead>
        <tbody>{data.rows.map(row => <tr key={row.id}><td>{row.id}</td><td>{row.memberId}</td><td>{fmtDay(row.date)}</td>
          <td>{Object.entries(row.values).map(([key,value]) => key + ": " + value).join(" · ")}</td>
          <td>{kind === "prediction" ? "Original prediction" : <><button className="text-button" onClick={() => setEdit(row)}>Edit</button><button className="text-button" onClick={() => setRemove(row)}>Delete</button></>}</td></tr>)}</tbody></table></div>}
    <div className="button-row pagination"><button className="button" disabled={!page || loading} onClick={() => setPage(page-1)}><ChevronLeft size={15}/> Previous</button>
      <span>Page {page+1}</span><button className="button" disabled={!data.more || loading} onClick={() => setPage(page+1)}>Next <ChevronRight size={15}/></button></div>
    {remove && <DeleteConfirmation action="delete-record" project={project} body={{id:remove.id,kind,revision:remove.revision}} title="Delete record" onClose={() => setRemove(null)} onDeleted={() => {setRemove(null);setPage(0);refresh(value => value+1);changed();}}>
      Remove this {datasetNames[kind].toLowerCase()} record for Member ID {remove.memberId}. An audit entry will be kept.
    </DeleteConfirmation>}
    {edit && <RecordEditor project={project} kind={kind} prior={edit === "new" ? null : edit} onClose={() => setEdit(null)}
      saved={() => {setEdit(null);refresh(value => value+1);changed();}}/>}
  </section>;
}
function DeleteConfirmation({ action, project, body, title, children, onClose, onDeleted }: { action:"delete-record" | "delete-import"; project:Project; body:object; title:string; children:React.ReactNode; onClose:()=>void; onDeleted:()=>void }) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  async function confirm() {
    setBusy(true); setError("");
    try { await api(action,project,requestJson(body)); onDeleted(); }
    catch (error) { setError(message(error)); setBusy(false); }
  }
  return <Modal title={title} onClose={() => { if (!busy) onClose(); }}>
    <p>{children}</p>{error && <p role="alert" className="error">{error}</p>}
    <div className="button-row"><button className="button" onClick={onClose} disabled={busy}>Cancel</button><button className="button danger" onClick={() => void confirm()} disabled={busy}>Confirm deletion</button></div>
  </Modal>;
}
function RecordEditor({project,kind,prior,onClose,saved}: {project:Project;kind:Dataset;prior:Row|null;onClose:()=>void;saved:()=>void}) {
  const fields = columns[kind];
  const [values,setValues] = useState(() => Object.fromEntries(fields.map(field => [field.key,
    String(field.key === "memberId" ? prior?.memberId ?? "" : field.key === "date" ? prior?.date ?? todaySingapore() :
      field.key === "id" ? prior?.id ?? "" : prior?.values[field.key] ?? "")])));
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  async function submit(event:FormEvent) {
    event.preventDefault();setBusy(true);setError("");
    try {
      await api("record",project,requestJson({dataset:kind,fields:values,
        edit:prior && {id:prior.id,revision:prior.revision,memberId:prior.memberId}}));
      saved();
    } catch (error) {setError(message(error));} finally {setBusy(false);}
  }
  return <Modal title={prior ? "Correct record" : "Add record"} onClose={() => {if (!busy) onClose();}}>
    <form className="form-grid" onSubmit={submit}><p>{datasetNames[kind]}</p>
      {kind === "validation" && <p>Prediction ID must belong to this Member ID and project. A staff assessment cannot precede the AI prediction. Original AI predictions are never edited here — add a new dated prediction to correct one.</p>}
      {kind === "assessment" && <p>Assessment versions: MMSE-30, SPPB-12, GDS-15, GDS-30. Scores must be whole numbers within the version range. GDS is supplementary — it never counts towards the funding KPI.</p>}
      {kind === "registry" && <p>Register the Member ID before adding any linked records for that senior. Member ID is fixed once saved.</p>}
      <div className="form-grid two">
      {fields.map(field => {
        const change = (value:string) => setValues({...values,[field.key]:value});
        return <label key={field.key}>{field.label}{field.required ? " *" : ""}
          {field.key === "centre" ? <select required value={values[field.key]} onChange={event => change(event.target.value)}><option value="">Select centre</option>{centres.map(centre => <option key={centre}>{centre}</option>)}</select> : field.choices || field.type === "boolean" ? <select required={field.required} value={values[field.key]} onChange={event => change(event.target.value)}>
            <option value="">Select</option>{(field.choices ?? ["true","false"]).map(choice => <option key={choice} value={choice}>{choice === "true" ? "Yes" : choice === "false" ? "No" : choice}</option>)}
          </select> : <input required={field.required} value={values[field.key]} readOnly={!!prior && (field.key === "memberId" || field.key === "id")}
            type={field.type === "date" ? "date" : field.type === "number" ? "number" : "text"} onChange={event => change(event.target.value)}/>}
        </label>;
      })}</div>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="button primary" disabled={busy} type="submit">Save record</button>
    </form>
  </Modal>;
}

export function Settings({project,changed}: {project:Project;changed:()=>void}) {
  const {data,error,loading} = useResource(project,"settings",defaultMethodology);
  if (loading) return <p role="status">Loading methodology…</p>;
  if (error) return <p className="error" role="alert">{error}</p>;
  return <SettingsForm project={project} initial={data} changed={changed}/>;
}
function SettingsForm({project,initial,changed}: {project:Project;initial:Methodology;changed:()=>void}) {
  const [draft,setDraft] = useState({...initial,effectiveDate:todaySingapore()});
  const [error,setError] = useState("");
  const [saved,setSaved] = useState("");
  const [busy,setBusy] = useState(false);
  const set = <K extends keyof Methodology>(key:K,value:Methodology[K]) => {setDraft(old => ({...old,[key]:value}));setSaved("");};
  const check = (key:"onboardingApproved"|"riskApproved"|"latestPredictionApproved"|"participationApproved"|"outcomeApproved"|"requireAll"|"declineDisqualifies"|"healthTargetConfirmed", label:string) =>
    <label className="checkbox"><input type="checkbox" checked={draft[key]} onChange={event => set(key,event.target.checked)}/>{label}</label>;
  const text = (key:"onboardingDefinition"|"riskDefinition"|"participationDefinition"|"outcomeDefinition"|"outcomeTargetReference", label:string) =>
      <label>{label}<textarea value={draft[key]} maxLength={2000} onChange={event => set(key,event.target.value)}/></label>;
  const number = (key:"minSessions"|"riskDueDays"|"followupMinDays"|"followupMaxDays",label:string) =>
    <label>{label}<input type="number" min={1} value={draft[key] ?? ""} onChange={event => set(key,event.target.value ? Number(event.target.value) : null)}/></label>;
  const target = (key: keyof Methodology["targets"], label: string) => <label>{label}<input type="number" required min={key === "risk" || key === "health" ? 0.01 : 1} max={key === "risk" || key === "health" ? 100 : 1_000_000} step={key === "risk" || key === "health" ? 0.01 : 1} value={draft.targets[key] || ""} onChange={event => {
    const value = Number(event.target.value);
    const approval = { onboarding:"onboardingApproved",risk:"riskApproved",participation:"participationApproved",health:"outcomeApproved" } as const;
    setDraft(old => ({...old, targets:{...old.targets,[key]:value},[approval[key]]:false,...(key === "health" ? {outcomeTargetReference:""} : {}) }));
    setSaved("");
  }}/></label>;
  async function save(event:FormEvent) {
    event.preventDefault();setBusy(true);setError("");setSaved("");
    try {
      const result = await api<Methodology>("settings",project,requestJson(draft));
      setDraft(result);setSaved("Saved methodology v" + result.version + ".");changed();
    } catch (error) {setError(message(error));} finally {setBusy(false);}
  }
  return <form className="panel staff-panel form-grid" onSubmit={save}>
    <div><h2>Operational definitions</h2><p>Current version {draft.version}. Mark a rule approved only after the organisation confirms the methodology.</p></div>
    <label>Effective date<input type="date" value={draft.effectiveDate} max={todaySingapore()} required onChange={event => set("effectiveDate",event.target.value)}/></label>
    <label>Approved by (name and role)<input value={draft.approver} maxLength={120} onChange={event => set("approver",event.target.value)} placeholder="e.g. Funding team lead"/></label>
    <fieldset><legend>Funding targets</legend>
      <p>Targets are versioned with the methodology. Imported data still populates the dashboard while a definition is pending, but the KPI is labelled provisional and is never funding-ready.</p>
      <div className="form-grid two">
        {project === "april" ? <>{target("onboarding","Senior onboarding target (seniors)")}{target("risk","Risk validation target (%)")}</> :
          <>{target("participation","Programme participation target (seniors)")}{target("health","Health outcome target (%)")}</>}
      </div>
      {project === "lharmoni" && <p>Health outcome target confirmed at 60% (Bond, 10 Dec 2026). The live dashboard previously showed 80% — that was wrong and is not used.</p>}
      {project === "lharmoni" && check("healthTargetConfirmed","Health outcome target confirmed by the funding team")}
    </fieldset>
    {project === "april" ? <>
      <fieldset><legend>Senior onboarding</legend>{target("onboarding","Onboarding target (seniors)")}{text("onboardingDefinition","Qualifying onboarding definition")}{check("onboardingApproved","Onboarding definition approved")}</fieldset>
      <fieldset><legend>Risk identification</legend>{target("risk","Risk validation target (%)")}{text("riskDefinition","Confirmed staff at-risk definition")}{check("latestPredictionApproved","Latest prediction and linked latest staff review rule approved")}
        <label>Inconclusive assessments<select value={draft.inconclusive} onChange={event => set("inconclusive",event.target.value as Methodology["inconclusive"])}>
          <option value="pending">Definition pending · exclude provisionally</option><option value="exclude">Exclude</option><option value="include">Include as unconfirmed</option></select></label>
        {number("riskDueDays","Approved assessment due rule in days (optional)")}{check("riskApproved","Risk validation methodology approved")}</fieldset>
    </> : <>
      <fieldset><legend>Programme participation</legend>{target("participation","Participation target (seniors)")}{text("participationDefinition","Qualifying participation definition")}
        {number("minSessions","Minimum number of distinct sessions (optional)")}{check("participationApproved","Participation definition approved")}</fieldset>
      <fieldset><legend>Health outcome achievement</legend>{target("health","Health outcome target (%)")}{text("outcomeTargetReference","Funding team target approval reference")}{text("outcomeDefinition","Approved outcome definition")}
        <div className="form-grid two">{number("followupMinDays","Minimum days from baseline")}{number("followupMaxDays","Maximum days from baseline")}</div>
        <div className="button-row">{(["SPPB","MMSE"] as const).map(domain => <label key={domain} className="checkbox"><input type="checkbox"
          checked={draft.requiredDomains.includes(domain)} onChange={event => set("requiredDomains",event.target.checked ? [...draft.requiredDomains,domain] : draft.requiredDomains.filter(value => value !== domain))}/>{domain}</label>)}</div>
        {check("requireAll","All selected domains need comparable results")}{check("declineDisqualifies","Decline in a comparable required domain disqualifies")}
        <label>Improvement or maintenance requirement<select value={draft.success} onChange={event => set("success",event.target.value as Methodology["success"])}>
          <option value="either">Either comparable domain qualifies</option><option value="all">Every comparable domain must qualify</option></select></label>
        <div className="thresholds">{instruments.map(type => <div className="form-grid two" key={type}>
          {(["improve","decline"] as const).map(key => <label key={key}>{type} {key === "improve" ? "improvement" : "decline"} threshold
            <input type="number" step="any" min={0.01} max={30} value={draft.thresholds[type]?.[key] || ""} onChange={event => {
              const next = { ...draft.thresholds, [type]: { improve:0,decline:0,...draft.thresholds[type],[key]:Number(event.target.value) } };
              if (!next[type]?.improve && !next[type]?.decline) delete next[type];
              set("thresholds",next);
            }}/></label>)}
        </div>)}</div>{check("outcomeApproved","Combined outcome methodology approved")}
      </fieldset>
    </>}
    {error && <p className="error" role="alert">{error}</p>}{saved && <p role="status">{saved}</p>}
    <button className="button primary" type="submit" disabled={busy}>Save methodology version</button>
  </form>;
}

