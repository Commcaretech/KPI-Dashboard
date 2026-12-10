"use client";

import { useState } from "react";
import { Activity, ArrowDownRight, BadgeCheck, Brain, Donut, ChevronDown, CircleAlert, ClipboardCheck, Clock3, Crosshair, Database, HeartPulse, Info, Lightbulb, ListChecks, UsersRound } from "lucide-react";
import type { Analytics, Kpi } from "@/lib/analytics";
import { fmtDay, fmtInt, fmtPct, fmtScore, domains, projectInfo } from "@/lib/model";
import type { DashboardData } from "@/lib/db";
import { ChartPanel, Modal } from "./charts";

export const isCount = (kpi: Kpi) => kpi.id === "onboarding" || kpi.id === "participation";
export function kpiValue(kpi: Kpi) {
  if (isCount(kpi)) return fmtInt(kpi.actual);
  const display = fmtPct(kpi.actual);
  return kpi.actual !== null && kpi.actual < kpi.target && display === fmtPct(kpi.target) ? "<" + display : display;
}
export function kpiTarget(kpi: Kpi) { return isCount(kpi) ? fmtInt(kpi.target) + " seniors" : fmtPct(kpi.target); }
/** Shown wherever a KPI value is displayed while its definition is unapproved:
 *  the figure is provisional and must never be read as funding-ready. */
export function provisionalNote(kpi: Kpi) {
  return kpi.approval === "pending" ? "Provisional — definition pending · Not funding-ready" : null;
}

function statusTone(status: Kpi["status"]) {
  return status === "Target achieved" ? "green" : status === "Below target" ? "red" : status === "Not available" ? "grey" : "amber";
}
function KpiStatus({ kpi }: {kpi:Kpi}) {
  const Icon = kpi.status === "Target achieved" ? BadgeCheck : kpi.status === "Not available" ? Info : CircleAlert;
  return <span className={"status " + statusTone(kpi.status)}><Icon size={12}/>{kpi.status}</span>;
}
function detail(kpi: Kpi) {
  if (kpi.actual === null) return isCount(kpi) ? "Awaiting qualifying records" : "Awaiting eligible assessments";
  const gap = kpi.actual - kpi.target;
  return isCount(kpi) ? fmtPct(kpi.actual / kpi.target * 100) + " of target · " + fmtInt(Math.max(0,-gap)) + " remaining" :
    fmtInt(kpi.numerator) + " of " + fmtInt(kpi.denominator) + " seniors · " + fmtScore(Math.abs(gap)) + " pp " + (gap < 0 ? "below" : gap > 0 ? "above" : "from") + " target";
}
function Progress({value,label}: {value:number | null; label:string}) {
  const width = Math.min(100,Math.max(0,value ?? 0));
  return <div className="progress" role="img" aria-label={value === null ? label + " unavailable" : label + " " + fmtPct(value)}>
    <span style={{width: width + "%"}}/>
  </div>;
}
export function SectionTitle({ title, subtitle, children }: {title:string;subtitle?:string;children?:React.ReactNode}) {
  return <div className="section-title"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>{children}</div>;
}
export function ExecutiveMetrics({data}: {data: Analytics}) {
  const april = data.project === "april";
  const risk = data.risk;
  const cohort = data.study;
  const outcomes = data.outcomes;
  const cards = [
    { title: april ? "Seniors Onboarded" : "Unique Programme Participants", icon: UsersRound, value: kpiValue(data.kpis[0]),
      foot: detail(data.kpis[0]), target: "Target " + kpiTarget(data.kpis[0]), type: "Funding KPI", kpi: data.kpis[0] },
    { title: april ? "Risk Identification Validation Rate" : "Health Outcome Achievement", icon: BadgeCheck, value: kpiValue(data.kpis[1]),
      foot: detail(data.kpis[1]), target: "Target " + kpiTarget(data.kpis[1]), type: "Funding KPI", kpi: data.kpis[1] },
    { title: april ? "AI-Flagged Seniors" : "Outcome Study Cohort", icon: april ? Activity : UsersRound,
      value: fmtInt(april ? risk.total : cohort.total), type: "Operational",
      foot: april ? (risk.total === null ? "Awaiting AI prediction records" : fmtInt(risk.assessed) + " assessed · " + fmtInt((risk.pending ?? 0) + (risk.review ?? 0)) + " awaiting · " + fmtPct(risk.completion) + " complete") :
        "Study reference ≈ 300 · " + fmtInt(cohort.total === null ? null : cohort.stages[0]) + " baseline assessed" },
    { title: april ? "Pending Risk Validation" : "Annual Follow-up Completion", icon: april ? Clock3 : ClipboardCheck,
      type: "Operational", value: fmtInt(april ? risk.pending === null ? null : risk.pending + (risk.review ?? 0) :
        outcomes.canPair && cohort.total !== null ? outcomes.validFollowup : null),
      foot: april ? risk.pending === null ? "Awaiting staff validation records" : fmtInt(risk.review) + " cases require review" + (risk.overdue === null ? "" : " · " + risk.overdue + " overdue") :
        cohort.total === null ? "Awaiting study assessment records" : outcomes.awaiting + " awaiting · " + outcomes.incomplete + " incomplete" },
  ];
  return <div className="metrics">{cards.map((card,index) => <article key={card.title} className="panel metric">
    <div className="metric-top"><div className={"metric-icon tint-" + index}><card.icon size={19}/></div>
      <span className={"metric-type " + (card.kpi ? "funding" : "")}>{card.type}</span></div>
    <h3>{card.title}</h3>
    <div className="metric-value"><strong>{card.value}</strong>{card.target && <span>{card.target}</span>}</div>
    {index === 0 && <Progress value={card.kpi?.actual == null ? null : card.kpi.actual / card.kpi.target * 100} label="Onboarding or participation target achieved"/>}
    <p title={card.foot}>{card.foot}</p>
    {card.kpi && <div className="metric-approval"><KpiStatus kpi={card.kpi}/></div>}
  </article>)}</div>;
}
export function OfficialPerformance({ data }: {data: Analytics}) {
  const [selected,setSelected] = useState<Kpi | null>(null);
  return <section className="official">
    <SectionTitle title="Official KPI Performance" subtitle="Cumulative results across the entire project">
      <span className="section-tag"><Crosshair size={13}/> Funding targets</span>
    </SectionTitle>
    {data.kpis.some(kpi => kpi.approval === "pending") && <p className="error" role="alert">Provisional results — one or more KPI definitions are pending. Imported data is shown, but no KPI is funding-ready until its definition is approved in Settings.</p>}
    {data.healthTargetPending && <p className="notice" role="status">Funding approval blocked. The health outcome target is shown as 60% provisionally. Record the funding team’s confirmed target and reference in Settings.</p>}
    <div className="two-col">{data.kpis.map((kpi,i) => {
      const count = isCount(kpi);
      const progress = kpi.actual === null ? null : count ? 100*kpi.actual/kpi.target : kpi.actual;
      return <article className="panel official-card" key={kpi.id}>
        <div className="official-top"><div className="panel-title"><span className="section-icon">{i === 0 ? <UsersRound size={16}/> : <Crosshair size={16}/>}</span><h3>{kpi.label}</h3></div>
          <KpiStatus kpi={kpi}/><button className="icon-button info-button" onClick={() => setSelected(kpi)} aria-label={"Methodology for " + kpi.label}><Info size={16}/></button>
        </div>
        {provisionalNote(kpi) && <p className="error">{provisionalNote(kpi)}</p>}
        {kpi.targetDisputed && <p className="error">Target disputed — confirm one value in Settings.</p>}
        <div className="official-value"><strong>{kpi.actual === null ? "—" : count ? fmtPct(progress) : kpiValue(kpi)}</strong>
          <span>{count ? fmtInt(kpi.numerator) + " of " + fmtInt(kpi.target) + " seniors" : fmtInt(kpi.numerator) + " of " + fmtInt(kpi.denominator) + " eligible seniors"}</span></div>
        <div className="progress-wrap">
          <Progress value={progress} label={count ? "Percentage of target" : kpi.label}/>
          {!count && <span className="target-mark" style={{left:kpi.target+"%"}} title={"Target "+kpiTarget(kpi)}/>}
        </div>
        <div className="official-foot"><span>{kpi.actual === null ? "Actual not available" : detail(kpi)}</span><strong>Target {kpiTarget(kpi)}</strong></div><p className="chart-note">Project cumulative · All dates, centres and cohorts · {kpi.version ? "Methodology v" + kpi.version + " · Effective " + fmtDay(kpi.effectiveDate) : "Default methodology"}</p>
      </article>;
    })}</div>
    {selected && <Modal title={selected.label} onClose={() => setSelected(null)}>
      <div className="methodology"><KpiStatus kpi={selected}/><dl>
        <dt>Target</dt><dd>{kpiTarget(selected)}</dd><dt>Formula</dt><dd>{selected.formula}</dd>
        <dt>Included records</dt><dd>{selected.included}</dd><dt>Excluded records</dt><dd>{selected.excludedRule}</dd>
        <dt>Reporting scope</dt><dd>{selected.scope}</dd><dt>Approval</dt><dd>{selected.approval === "approved" ? "Approved" : "Awaiting approval"} · Methodology v{selected.version}{selected.effectiveDate && " · Effective " + fmtDay(selected.effectiveDate)}</dd>
        <dt>Funding-ready</dt><dd>{selected.fundingReady ? "Yes — definition approved" : "No — provisional, definition pending"}</dd>
        {selected.targetDisputed && <><dt>Target dispute</dt><dd>Target disputed — confirm one value in Settings.</dd></>}
        <dt>Limitations</dt><dd>{selected.limitations}</dd></dl></div>
    </Modal>}
  </section>;
}

export function FundingDataQuality({ data }: { data: DashboardData }) {
  return <section className="panel staff-panel" aria-label="Funding data quality">
    <div><h2>Funding data quality</h2><p>
      {data.kpis.map(kpi => kpi.label + " · " + fmtInt(isCount(kpi) ? kpi.numerator : kpi.denominator) + " eligible members").join("  |  ")}
    </p></div>
    <p>{fmtInt(data.imports?.missing ?? null)} missing Member IDs · {fmtInt(data.imports?.invalid ?? null)} invalid scores · {fmtInt(data.quality.missingBaseline)} missing baseline · {fmtInt(data.quality.missingFollowup)} missing follow-up · {fmtInt(data.quality.unconfirmed)} unconfirmed definitions</p>
  </section>;
}

export function PrimaryAnalysis({data}: {data: Analytics}) {
  const [staff,setStaff] = useState(false);
  const risk = data.risk;
  if (data.project === "april") {
    return <div className="two-col primary-charts">
      <div className="chart-switch-wrap">
        <ChartPanel title={staff ? "Staff Risk Distribution" : "AI Risk Distribution"} caption="Unique seniors by recorded risk tier"
          kind="donut" icon={<Donut size={17}/>} data={staff ? risk.staffDistribution : risk.distribution}
          empty="Import AI risk predictions to view the distribution." note={risk.total !== null ? (staff ? "Completed staff reviews of flagged cases." : fmtInt(risk.classified) + " seniors with a classified AI tier. Shares include unclassified predictions.") : undefined}/>
        {risk.staffDistribution.some(row => row.count) && <button className="text-button chart-switch" onClick={() => setStaff(!staff)}>View {staff ? "AI predictions" : "staff assessments"}</button>}
      </div>
      <ChartPanel title="Risk Tier Validation" caption="Staff review outcomes for AI-flagged seniors" data={risk.agreement} empty="Completed staff reviews will appear here." icon={<ListChecks size={17}/>}
        note={risk.total !== null ? "Exact agreement " + fmtPct(risk.exact) + " · Overestimated " + fmtPct(risk.over) + " · Underestimated " + fmtPct(risk.under) + ". Chart shares use all flagged seniors. Agreement rates use reviews with both tiers." : undefined}/>
    </div>;
  }
  return <div className="two-col primary-charts">
    <ChartPanel title="Health Outcome Comparison" caption="Physical, cognitive and emotional well-being" data={[]} kind="stack" icon={<HeartPulse size={17}/>}
      series={data.outcomes.domains.map(item => ({ ...item, label: item.type }))} empty="Add study enrolments and eligible paired assessments."
      note="Shares use the selected study cohort. GDS is supplementary and excluded from the funding KPI."/>
    <ChartPanel title="Programme Participation Analysis" caption="Unique seniors within each programme category" data={data.programme} icon={<UsersRound size={17}/>}
      empty="Import programme records to compare participation." note="A senior can appear in several categories and counts once in the overall KPI."/>
  </div>;
}
export function Insights({data}: {data: Analytics}) {
  return <section className="panel insights"><div className="panel-title"><span className="section-icon warm"><Lightbulb size={17}/></span>
    <div><h2>Management Insights</h2><p>Observations from the current results and record coverage</p></div></div>
    <div className="insight-grid">{data.insights.map(item => <div key={item.title}><span className={"insight-dot " + item.tone}/><div><strong>{item.title}</strong><p>{item.body}</p></div></div>)}</div>
  </section>;
}
function Details({title,icon,children}: {title:string;icon: React.ReactNode;children:React.ReactNode}) {
  return <details className="panel detail-section"><summary><span className="section-icon">{icon}</span><h3>{title}</h3><ChevronDown size={16}/></summary><div className="detail-content">{children}</div></details>;
}
function Breakdown({rows}: {rows: {label:string;value:string | number | null}[]}) {
  return <div className="table-wrap"><table><tbody>{rows.map(row => <tr key={row.label}><th scope="row">{row.label}</th>
    <td>{typeof row.value === "string" ? row.value : fmtInt(row.value)}</td></tr>)}</tbody></table></div>;
}
export function ScoreCards({ data }: {data: Analytics}) {
  return <div className="three-col">{data.project === "april" ? data.assessmentOverview.map(item =>
    <article className="mini-card" key={item.type}><span className="eyebrow">{item.type}</span><h3>{domains[item.type]}</h3>
      <Breakdown rows={[
        {label:"Seniors assessed",value:data.registered === null ? null : item.assessed},
        {label:"Coverage of registered seniors",value:fmtPct(item.coverage)},
        {label:"Latest average score",value:fmtScore(item.average)},
        {label:"Missing valid assessment",value:data.registered === null ? null : item.missing},
      ]}/>{item.mixedVersions && <p>Multiple versions present. Average withheld.</p>}</article>) :
    data.outcomes.domains.map(item => <article className="mini-card" key={item.type}><span className="eyebrow">{item.type}</span><h3>{item.label}</h3>
      <Breakdown rows={[
        {label:"Baseline average",value:fmtScore(item.baseline)},{label:"Year-one average",value:fmtScore(item.followup)},
        {label:"Average change",value:item.change !== null && item.change > 0 ? "+" + fmtScore(item.change) : fmtScore(item.change)},
        {label:"Comparable seniors",value:data.study.total === null || !data.outcomes.canPair ? null : item.paired},
      ]}/>{item.mixedVersions && <p>Multiple versions present. Combined scores and outcomes are withheld.</p>}{item.type === "GDS" && <p>Lower scores indicate fewer reported symptoms.</p>}</article>)}</div>;
}
export function Additional({ data }: {data: DashboardData}) {
  const [trend,setTrend] = useState(0);
  const series = data.trends[trend] ?? data.trends[0];
  const study = data.study;
  const april = data.project === "april";
  return <section className="additional"><SectionTitle title="Supporting Analysis" subtitle="Assessments, study monitoring and data quality"/>
    {april && <Details title="Risk Validation Breakdown" icon={<ClipboardCheck size={16}/>}>
      <Breakdown rows={data.risk.breakdown}/><p>Project cumulative. Completed reviews with an eligible at-risk decision contribute to the KPI denominator. Inconclusive cases are {data.methods.inconclusive === "include" ? "included as unconfirmed" : "excluded"}{data.methods.inconclusive === "pending" ? " while their treatment awaits approval" : ""}.</p>
    </Details>}
    <Details title={april ? "Assessment Overview" : "Assessment Score Comparison"} icon={<Brain size={16}/>}><ScoreCards data={data}/></Details>
    <Details title="Outcome Study Monitoring" icon={<UsersRound size={16}/>}>
      <p>Proposed reference cohort of approximately 300 seniors over three years.</p>
      <div className="study-flow">{["Enrolled","Baseline","Year 1","Year 2","Year 3"].map((label,index) => <div key={label}><strong>{fmtInt(study.total === null ? null : index === 0 ? study.total : study.stages[index-1])}</strong><span>{label}</span></div>)}</div>
      <Breakdown rows={april ? [{label:"Missing baseline",value:study.total === null ? null : study.ongoingBaselineGap},{label:"Outstanding year-one assessment",value:study.total === null ? null : study.outstanding}] : [
        {label:"Eligible year-one follow-up",value:study.total === null || !data.outcomes.canPair ? null : data.outcomes.validFollowup},
        {label:"Follow-up due",value:study.total === null || !data.outcomes.canPair ? null : data.outcomes.due},
        {label:"Ineligible study enrolments (cumulative)",value:data.recordCount ? data.quality.excludedOutcome.ineligible : null},
        {label:"Missing required baseline",value:study.total === null ? null : data.outcomes.missingBaseline},
        {label:"Missing year-one assessment",value:study.total === null ? null : data.outcomes.missingFollowup},
        {label:"Version, window or incomplete comparison",value:study.total === null || !data.outcomes.canPair ? null : data.outcomes.outside},
      ]}/>
    </Details>
    {april && data.adoption.some(item => item.count) && <Details title="APRIL Tools Adoption" icon={<Activity size={16}/>}>
      <p>Supplementary operational usage records.</p><Breakdown rows={data.adoption.map(item => ({label:item.label,value:item.count}))}/>
    </Details>}
    {!april && <Details title="Longitudinal Health Trends" icon={<ArrowDownRight size={16}/>}>
      {series && <label className="trend-select">Assessment <select value={data.trends.indexOf(series)} onChange={event => setTrend(Number(event.target.value))}>
        {data.trends.map((item,index) => <option key={item.version} value={index}>{item.type} · {item.version}</option>)}</select></label>}
      <ChartPanel title="Assessment scores by year" caption="Latest valid assessment per senior each year" data={[]} kind="line" line={series?.periods}
        empty="Trends appear when an assessment version has records in multiple years." note="Annual cohort membership may change. Scores are compared within the same instrument version."/>
    </Details>}
    <Details title="Data Quality & Completeness" icon={<Database size={16}/>}>
      <Breakdown rows={[{label:"Last successful import",value:fmtDay(data.imports?.last)},{label:"Available records",value:data.recordCount || null},
        {label:"Duplicate import rows",value:data.imports?.duplicates ?? null},{label:"Missing Member IDs",value:data.imports?.missing ?? null},
        {label:"Invalid assessment scores",value:data.imports?.invalid ?? null},{label:"Missing baseline assessments",value:data.quality.missingBaseline},
        {label:"Missing follow-up assessments",value:data.quality.missingFollowup},...(april ? [{label:"Unreviewed flagged predictions",value:data.quality.unreviewed}] : []),
        {label:"Unconfirmed funding KPI definitions",value:data.quality.unconfirmed}]}/>
    </Details>
  </section>;
}
export function ProjectIntro({ project }: {project: Analytics["project"]}) {
  const info = projectInfo[project];
  return <div className="hero">
    <div className="hero-copy"><div className="hero-kicker"><span/> ACTIVE AGEING CENTRES</div>
      <h1>{info.name}</h1><p>{info.description}</p>
      <details className="project-details"><summary>About this project <ChevronDown size={13}/></summary>
        <div><strong>{info.full}</strong><p>{info.components.join(" · ")}</p>{project === "lharmoni" && <p>Health funding outcomes use MMSE and SPPB. GDS is shown as supplementary information. See Official KPI Performance for the target and approval status.</p>}</div></details>
    </div>
    <div className="hero-art" aria-hidden="true"><i/><i/><i/><i/><Activity size={152} strokeWidth={0.7}/><span/><span/><span/></div>
  </div>;
}
export function DeepDive({ data }: {data: DashboardData}) {
  return <><PrimaryAnalysis data={data}/>{data.project === "april" && <div className="panel deep-breakdown"><SectionTitle title="Risk Validation Breakdown" subtitle="Cumulative funding KPI inputs"/><Breakdown rows={data.risk.breakdown}/></div>}
    <div className="deep-scores"><SectionTitle title={data.project === "april" ? "Assessment Overview" : "Assessment Score Comparison"} subtitle={data.project === "april" ? "Assessment coverage and latest scores" : "Baseline and year-one assessment pairs"}/><ScoreCards data={data}/></div>
  </>;
}

