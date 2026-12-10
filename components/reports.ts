import type { DashboardData } from "@/lib/db";
import { fmtInt, fmtDay, projectInfo, reportingLabel, todaySingapore } from "@/lib/model";
import { saveFile } from "@/lib/client-api";
import { kpiTarget, kpiValue } from "./overview";

type Tabular = (string | number | null)[][];
function charts(report: DashboardData): { name:string; rows:Tabular }[] {
  return report.project === "april" ? [
    {name:"AI risk distribution",rows:[["Recorded tier","Unique seniors"],...report.risk.distribution.map(row => [row.label,report.risk.total === null ? null : row.count])]},
    {name:"Risk tier validation",rows:[["Staff review outcome","Unique seniors"],...report.risk.agreement.map(row => [row.label,report.risk.total === null ? null : row.count])]},
  ] : [
    {name:"Health outcome comparison",rows:[["Domain","Improved","Maintained","Declined","Unclassified","Valid pairs"],
      ...report.outcomes.domains.map(row => [row.type,...row.outcomes.map(outcome => report.study.total === null ? null : outcome.count),report.study.total === null ? null : row.paired])]},
    {name:"Programme participation",rows:[["Category","Unique seniors","Attendance entries","Sessions"],...report.programme.map(row => [row.label,row.count,row.entries,row.sessions])]},
  ];
}
export async function downloadReport(format: "pdf" | "excel", reports: DashboardData[]) {
  const generated = todaySingapore();
  if (format === "excel") {
    const {default:writeWorkbook} = await import("write-excel-file/browser");
    const sheets = reports.map(report => {
      const rows: Tabular = [];
      rows.push(["AAC Project Outcomes Dashboard · "+projectInfo[report.project].name]);
      rows.push(["Reporting dates",reportingLabel(report.scope),"Centre",report.scope.centre ?? "All centres","Cohort",report.scope.cohort ?? "All cohorts"]);
      rows.push(["Generated",generated,"Last successful import",fmtDay(report.lastUpdate)]);
      rows.push([],["Funding KPI","Actual","Target","Numerator","Denominator","Status","Approval","Exclusions","Pending","Scope","Methodology version","Effective date","Limitations"]);
      for (const kpi of report.kpis) rows.push([kpi.label,kpiValue(kpi),kpiTarget(kpi),kpi.numerator,kpi.denominator,kpi.status,kpi.approval,kpi.excluded,kpi.pending,kpi.scope,kpi.version,kpi.effectiveDate || null,kpi.limitations]);
      for (const chart of charts(report)) {rows.push([],[chart.name],...chart.rows);}
      rows.push([],["Management insights"],...report.insights.map(row => [row.title,row.body]),[],["Data limitations"]);
      if (report.project === "lharmoni") {
        const excluded = report.quality.excludedOutcome;
        rows.push(["Health outcome exclusions","Missing baseline",excluded.missingBaseline,"Missing follow-up",excluded.missingFollowup,"Incomplete or outside window",excluded.outsideOrIncomplete,"Ineligible study enrolments",excluded.ineligible]);
      }
      rows.push(["Missing baseline assessments",report.quality.missingBaseline,"Missing follow-up assessments",report.quality.missingFollowup]);
      return { sheet:projectInfo[report.project].short, columns:Array.from({length:12},(_,index) => ({width:index === 0 ? 40 : index === 11 ? 65 : 23})),
        data:rows.map((row,index) => row.map(value => index === 0 || index === 4 ? {value,fontWeight:"bold" as const} : value)) };
    });
    saveFile(await writeWorkbook(sheets,{worker:false}).toBlob(),"aac-outcomes-"+generated+".xlsx");
    return;
  }
  const {jsPDF} = await import("jspdf");
  const pdf = new jsPDF();
  let y = 20;
  const ensure = (height:number) => {if (y + height > 276) {pdf.addPage();y = 20;}};
  const write = (text:string,size=10,bold=false) => {
    pdf.setFont("helvetica",bold ? "bold" : "normal");pdf.setFontSize(size);
    pdf.setTextColor(32,49,51);
    const safe = text.replace(/[—–]/g,"-").replace(/÷/g,"/").replace(/×/g,"x").replace(/≥/g,">=").replace(/’/g,"'");
    for (const line of pdf.splitTextToSize(safe,172) as string[]) {ensure(size*.45+2);pdf.text(line,19,y);y+=size*.45+1;}
  };
  reports.forEach((report,index) => {
    if (index) {pdf.addPage();y=20;}
    write("AAC Project Outcomes Dashboard",12,true);
    write(projectInfo[report.project].name,23,true);
    write("Buddhist Compassion Relief Tzu Chi Foundation (Singapore)");
    write("Period: " + reportingLabel(report.scope) + " | Generated: " + generated);
    write((report.scope.centre ?? "All centres") + " | " + (report.scope.cohort ?? "All cohorts") + " | " + fmtDay(report.lastUpdate));
    y+=4;
    write("Official KPI Performance",15,true);
    for (const kpi of report.kpis) {
      write(kpi.label + "  |  " + kpiValue(kpi) + "  |  Target " + kpiTarget(kpi),12,true);
      write(kpi.status + " | " + fmtInt(kpi.numerator) + " / " + fmtInt(kpi.denominator) + " | Methodology v" + kpi.version + " (" + kpi.approval + ")");
      write(kpi.scope + (kpi.effectiveDate ? " | Effective " + kpi.effectiveDate : "") + " | " + kpi.limitations);
      y+=2;
    }
    for (const chart of charts(report)) {
      ensure(22);write(chart.name,12,true);
      const points = chart.rows.slice(1).filter(row => typeof row[1] === "number");
      if (!points.length) {write("No data available.");continue;}
      const stack = chart.name === "Health outcome comparison";
      const counts = points.map(row => stack ? row.slice(1,5).map(Number) : [Number(row[1])]);
      const max = Math.max(1,...counts.map(row => row.reduce((a,b) => a+b,0)));
      const colors = [[33,142,108],[70,116,180],[176,84,93],[147,157,163]] as const;
      points.forEach((row,i) => {
        ensure(13);
        write(String(row[0]) + "  " + (stack ? counts[i].map((count,i) => chart.rows[0][i+1] + " " + count).join(" | ") + " | Valid pairs " + row[5] : row[1]),9);
        let x=19;
        for (const [index,count] of counts[i].entries()) {
          const [r,g,b] = colors[index];pdf.setFillColor(r,g,b);const width = 145*count/max;
          if (width) pdf.rect(x,y-2,width,2.5,"F");
          x+=width;
        }
        y+=4;
      });
      y+=3;
    }
    write("Management insights",15,true);
    for (const item of report.insights) write(item.title + " - " + item.body);
    write("Data limitations",12,true);
    write("Missing baseline: " + fmtInt(report.quality.missingBaseline) + " | Missing follow-up: " + fmtInt(report.quality.missingFollowup));
    if (report.project === "lharmoni") write("GDS observations are supplementary. Paired assessments describe observed changes following participation.");
  });
  pdf.save("aac-outcomes-"+generated+".pdf");
}
