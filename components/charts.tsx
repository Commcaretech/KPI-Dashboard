"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { ArrowDownToLine, BarChart3, Expand, Table2, X, ChartNoAxesCombined, Donut } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, XAxis, YAxis, Tooltip } from "recharts";
import { fmtInt, fmtPct, fmtScore } from "@/lib/model";
import type { Point } from "@/lib/analytics";

const color = (key: string) => "var(--chart-" + key + ")";
type ExtraPoint = Point & { entries?: number; sessions?: number | null };
type ChartProps = {
  title: string; caption: string; data: ExtraPoint[]; kind?: "donut" | "bar" | "stack" | "line";
  series?: { label: string; paired: number; outcomes: Point[] }[];
  line?: { label: string; average: number; count: number }[];
  empty: string; note?: string; icon?: ReactNode;
};
const round = (n: number) => Math.round(n * 100) / 100;

export function Modal({ title, children, onClose, wide = false }: {title: string; children: ReactNode; onClose: () => void; wide?: boolean}) {
  const id = useId();
  return <dialog className={"modal " + (wide ? "wide" : "")} aria-labelledby={id}
    ref={element => { if (element && !element.open) element.showModal(); }}
    onCancel={event => {event.preventDefault();onClose();}} onClick={event => {if (event.target === event.currentTarget) onClose();}}>
    <div className="modal-inner"><div className="panel-heading"><h2 id={id}>{title}</h2>
      <button className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={18}/></button>
    </div>{children}</div>
  </dialog>;
}
export function EmptyChart({kind, text}: {kind: string; text: string}) {
  return <div className={"empty-chart empty-" + kind}>
    {kind === "donut" ? <div className="ghost-donut" aria-hidden="true"><Donut size={21}/></div> :
      <div className="ghost-bars" aria-hidden="true"><span/><span/><span/><span/></div>}
    <div><strong>No data available</strong><p>{text}</p></div>
  </div>;
}

export function ChartPanel({ title, caption, data, kind = "bar", series = [], line = [], empty, note, icon }: ChartProps) {
  const [measure,setMeasure] = useState("count");
  const [table,setTable] = useState(false);
  const [expanded,setExpanded] = useState(false);
  const [error,setError] = useState("");
  const capture = useRef<HTMLDivElement>(null);
  const programme = data.some(row => row.entries !== undefined);
  const metric = measure === "entries" || measure === "sessions" ? measure : "count";
  const total = data.reduce((sum, row) => sum + row.count, 0);
  const present = kind === "stack" ? series.some(row => row.outcomes.some(item => item.count)) : kind === "line" ? !!line.length : total > 0;
  const countRows = data.map(row => ({ ...row, value: measure === "%" ? total ? 100 * row.count / total : 0 : row[metric] ?? 0 }));
  const stackLabels = series[0]?.outcomes.map(row => row.label) ?? [];
  const stackColors = series[0]?.outcomes.map(row => row.color ?? "grey") ?? [];
  const stackRows = series.map(row => {
    const cohort = row.outcomes.reduce((sum,item) => sum + item.count, 0);
    return { label: row.label, paired: row.paired, cohort, outcomes: row.outcomes, ...Object.fromEntries(row.outcomes.map(item =>
      [item.label, measure === "%" ? cohort ? 100 * item.count / cohort : 0 : item.count])) };
  });
  async function imageDownload() {
    if (!capture.current) return;
    try {
      const { toBlob } = await import("html-to-image");
      const blob = await toBlob(capture.current, {
        pixelRatio: 2, skipFonts: true,
        backgroundColor: getComputedStyle(capture.current).getPropertyValue("--surface").trim(),
        filter: node => !(node instanceof HTMLElement && node.classList.contains("chart-controls")),
      });
      if (!blob) throw new Error();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url; link.download = title.toLowerCase().replace(/[^a-z0-9]+/g, "-") + ".png"; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { setError("The chart image could not be created in this browser."); }
  }
  const options = programme ? [["count","Unique"],["entries","Entries"],["sessions","Sessions"]] : [["count","Count"],["%","%"]];
  const tooltip = { background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 10, color: "var(--text)", fontSize: 12 };
  const tick = { fill: "var(--muted)", fontSize: 11 };
  const unit = measure === "%" ? "%" : "";
  const viz = (!present ? <EmptyChart kind={kind} text={empty}/> :
    table ? <div className="table-wrap"><table><caption className="sr-only">{title}</caption><thead><tr>
      {(kind === "stack" ? ["Assessment","Valid pairs", ...stackLabels] : kind === "line" ? ["Year","Average score","Seniors"] : programme ?
        ["Category","Unique seniors","Attendance","Sessions"] : ["Category","Count","Share"]).map(label => <th key={label}>{label}</th>)}
      </tr></thead><tbody>
      {kind === "stack" ? stackRows.map(row => <tr key={row.label}><td>{row.label}</td><td>{row.paired}</td>{row.outcomes.map(item =>
        <td key={item.label}>{item.count} ({fmtPct(row.cohort ? 100 * item.count / row.cohort : null)})</td>)}</tr>) :
        kind === "line" ? line.map(row => <tr key={row.label}><td>{row.label}</td><td>{fmtScore(row.average)}</td><td>{row.count}</td></tr>) :
        data.map(row => <tr key={row.label}><td>{row.label}</td><td>{row.count}</td>{programme ? <><td>{row.entries}</td><td>{fmtInt(row.sessions ?? null)}</td></> :
          <td>{fmtPct(total ? 100 * row.count / total : null)}</td>}</tr>)}
      </tbody></table></div> :
    kind === "donut" ? <div className="donut-layout"><div className="donut-real">
      <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{width: 200,height: 168}}>
      <PieChart><Pie data={countRows} nameKey="label" dataKey="count" innerRadius="66%" outerRadius="92%" stroke="var(--surface)" strokeWidth={2} isAnimationActive={false}>
      {countRows.map(row => <Cell key={row.label} fill={color(row.color ?? "mint")}/>)}</Pie>
      <Tooltip contentStyle={tooltip} formatter={(value) => [String(value) + " · " + fmtPct(Number(value) * 100 / total), "Seniors"]}/></PieChart></ResponsiveContainer>
      <div className="donut-total"><strong>{fmtInt(total)}</strong><small>seniors</small></div></div>
      <div className="donut-legend">{countRows.map(row => <div key={row.label}><i style={{background:color(row.color ?? "mint")}}/>{row.label}<strong>{measure === "%" ? fmtPct(row.value) : fmtInt(row.count)}</strong></div>)}</div>
    </div> :
    <div className="chart-plot" style={kind === "bar" ? { minHeight: Math.max(168, 28 * data.length + 28) } : undefined}>
      <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{width: 430,height: 170}}>
        {kind === "line" ? <LineChart data={line} margin={{top:8,right:12,bottom:0,left:0}}>
          <CartesianGrid stroke="var(--border)" vertical={false}/><XAxis dataKey="label" tick={tick}/><YAxis tick={tick} width={34}/>
          <Tooltip contentStyle={tooltip} formatter={(value,_name,item) => [fmtScore(Number(value)) + " · " + item.payload.count + " seniors", "Average score"]}/>
          <Line dataKey="average" type="linear" stroke="var(--accent)" strokeWidth={2} isAnimationActive={false}/>
        </LineChart> : kind === "stack" ? <BarChart data={stackRows} layout="vertical" margin={{top:4,right:10,bottom:0,left:0}} barSize={19}>
          <XAxis type="number" tick={tick} tickFormatter={value => String(value)+unit} domain={[0, measure === "%" ? 100 : "auto"]}/>
          <YAxis type="category" dataKey="label" tick={tick} width={53}/>
          <Tooltip contentStyle={tooltip} cursor={{fill:"var(--surface-alt)"}} formatter={(_value,name,item) => {
            const segment = (item.payload.outcomes as Point[]).find(row => row.label === name);
            const count = segment?.count ?? 0;
            return [count + " · " + fmtPct(item.payload.cohort ? 100 * count / item.payload.cohort : null) + " · " + item.payload.paired + " valid pairs", name];
          }}/>
          {stackLabels.map((label,index) => <Bar key={label} dataKey={label} stackId="health" fill={color(stackColors[index])} isAnimationActive={false}/>)}
        </BarChart> : <BarChart data={countRows} layout="vertical" margin={{top:4,right:12,bottom:0,left:0}} barSize={13}>
          <XAxis type="number" tick={tick} tickFormatter={value => String(value)+unit} allowDecimals={measure === "%"}/>
          <YAxis type="category" dataKey="label" tick={tick} width={125}/>
          <Tooltip contentStyle={tooltip} cursor={{fill:"var(--surface-alt)"}} formatter={(value,_name,item) => [
            programme ? fmtInt(item.payload[metric] ?? null) : item.payload.count + " · " + fmtPct(total ? 100 * item.payload.count / total : null), programme ? options.find(([key]) => key === measure)?.[1] : "Seniors"]}/>
          <Bar dataKey="value" radius={[0,5,5,0]} isAnimationActive={false}>
            {countRows.map(row => <Cell key={row.label} fill={color(row.color ?? "accent")}/>)}
          </Bar>
        </BarChart>}
      </ResponsiveContainer>
    </div>);
  const body = <>{viz}{kind === "stack" && <div className="stack-legend">{stackLabels.map((label,i) =>
    <span key={label}><i style={{background:color(stackColors[i])}}/>{label}</span>)}</div>}
    {present && kind === "stack" && <p className="chart-note">{series.map(row => row.label + " " + row.paired).join(" · ")} valid pairs</p>}
    {note && <p className="chart-note">{note}</p>}</>;
  const controls = <div className="chart-controls">
    {kind !== "line" && <div className="segmented" aria-label="Chart measure">{options.map(([key,label]) =>
      <button key={key} aria-pressed={measure === key} onClick={() => setMeasure(key)}>{label}</button>)}</div>}
    <button className="icon-button" aria-label={table ? "Show chart" : "Show data table"} aria-pressed={table} onClick={() => setTable(!table)} disabled={!present}>{table ? <BarChart3 size={15}/> : <Table2 size={15}/>}</button>
    <button className="icon-button image-control" aria-label="Download chart image" onClick={imageDownload}><ArrowDownToLine size={15}/></button>
    <button className="icon-button" aria-label="Expand chart" onClick={() => setExpanded(true)}><Expand size={15}/></button>
  </div>;
  return <section className="panel chart-panel"><div ref={capture} className="chart-capture">
    <div className="panel-heading chart-heading"><div className="panel-title"><span className="section-icon">{icon ?? <ChartNoAxesCombined size={17}/>}</span>
      <div><h3>{title}</h3><p>{caption}</p></div></div>{controls}</div>
    <div role="group" aria-label={title + ". " + (present ? kind === "stack" ? series.map(row => row.label + ", " + row.paired + " valid pairs").join("; ") : kind === "line" ? line.map(row => row.label + ", " + round(row.average)).join("; ") : data.map(row => row.label + ", " + row.count).join("; ") : "No data available.")}>{body}</div>
  </div>{error && <p className="error" role="alert">{error}</p>}
  {expanded && <Modal title={title} onClose={() => setExpanded(false)} wide>{controls}{body}</Modal>}</section>;
}

