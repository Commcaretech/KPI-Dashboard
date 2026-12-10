import { instruments, isDate, mapCentre, stages, tiers, tools, type ImportDataset, type Row } from "./model";

type Field = { key: string; label: string; required?: boolean; choices?: readonly string[]; type?: "date" | "boolean" | "number" };
const field = (key: string, label: string, required = false, options: Partial<Field> = {}): Field => ({ key, label, required, ...options });
const member = field("memberId", "Member ID", true);
const id = field("id", "Record ID");
const date = field("date", "Record date", true, { type: "date" });
const assessment = [member, id, date, field("instrument","Assessment type",true,{ choices: instruments }),
  field("version","Assessment version",true,{ choices: ["MMSE-30","SPPB-12","GDS-15","GDS-30"] }),
  field("score","Score",true,{ type: "number" }), field("valid","Valid assessment",true,{ type: "boolean" }),
  field("assessor","Assessor reference"), field("notes","Notes")];
export const columns: Record<ImportDataset, Field[]> = {
  registry: [member, field("centre","Centre",true,{ choices: ["Nanyang","Bukit Batok"] })],
  onboarding: [member, id, date, field("qualified","Qualified onboarding",true,{ type: "boolean" })],
  prediction: [member, { ...id, required: true, label: "Prediction ID" }, date, field("tier","AI risk tier",false,{ choices: [...tiers,"unclassified"] }),
    field("flagged","AI flagged at-risk",true,{ type: "boolean" }), field("domain","Risk domain"), field("model","Model version")],
  validation: [member,id,date,field("predictionId","Prediction ID",true),field("staffTier","Staff risk tier",false,{ choices: tiers }),
    field("confirmed","Confirmed at-risk",false,{ choices: ["yes","no"] }), field("status","Validation status",true,{ choices: ["complete","pending","inconclusive","review"] }),
    field("reason","Disagreement reason"), field("followup","Follow-up status")],
  assessment: [...assessment, field("stage","Stage",true,{ choices: stages })],
  baseline: assessment,
  followup: [...assessment, field("stage","Follow-up year",true,{ choices: ["year1","year2","year3"] })],
  study: [member,id,date,field("cohort","Outcome study cohort",true),field("eligible","Eligible for study",true,{ type: "boolean" })],
  usage: [member,id,date,field("tool","Tool",true,{ choices: tools })],
  participation: [member,id,date,field("programme","Programme",true),field("category","Programme category",true),field("sessionId","Session ID"),
    field("attendance","Attendance status",true,{ choices: ["attended","absent","cancelled"] }),field("qualifying","Qualifying participant",true,{ type: "boolean" })],
};
export function columnGuess(fields: Field[], headers: string[]) {
  const normalize = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");
  return Object.fromEntries(fields.map(spec => [spec.key, headers.find(header =>
    [normalize(spec.key),normalize(spec.label)].includes(normalize(header))) ?? ""]));
}
const identity: Record<Row["kind"], string[]> = {
  registry: [], onboarding: [], prediction: ["id"], validation: ["predictionId"], assessment: ["instrument","version","stage"],
  study: ["cohort"], usage: ["tool"], participation: ["programme","sessionId"],
};
export function naturalKey(row: Row) {
  return JSON.stringify([row.memberId, row.kind, row.kind === "registry" ? "" : row.date,
    ...identity[row.kind].map(key => key === "id" ? row.id : row.values[key] ?? "")]);
}
export function normalizeRecord(dataset: ImportDataset, raw: Record<string, string>) {
  const values: Row["values"] = {};
  const errors: string[] = [];
  const hints = { missingId: false, badScore: false };
  for (const spec of columns[dataset]) {
    const rawValue = (raw[spec.key] ?? "").trim();
    // Centre values are normalised at import: "Tzu Chi SEEN @ Nanyang" ->
    // "Nanyang", "Tzu Chi SEEN @ Bukit Batok" -> "Bukit Batok". An
    // unrecognised centre is an error, not silently accepted.
    const value = spec.key === "centre" ? (mapCentre(rawValue) ?? rawValue) : rawValue;
    if (!value) {
      if (spec.required) errors.push(spec.label + " is required.");
      if (spec.key === "memberId") hints.missingId = true;
      if (spec.key === "score") hints.badScore = true;
      continue;
    }
    if (value.length > (spec.key === "notes" || spec.key === "reason" ? 1000 : 120)) {
      errors.push(spec.label + " is too long."); continue;
    }
    if (spec.type === "date") {
      if (!isDate(value)) errors.push(spec.label + " must use YYYY-MM-DD.");
      else values[spec.key] = value;
    } else if (spec.choices) {
      const choice = spec.choices.find(choice => choice.toLowerCase() === value.toLowerCase());
      if (choice === undefined) errors.push(spec.label + " must be one of " + spec.choices.join(", ") + ".");
      else values[spec.key] = choice;
    } else if (spec.type === "boolean") {
      if (/^(true|yes|1)$/i.test(value)) values[spec.key] = true;
      else if (/^(false|no|0)$/i.test(value)) values[spec.key] = false;
      else errors.push(spec.label + " must be yes or no.");
    } else if (spec.type === "number") {
      if (!/^-?\d+(\.\d+)?$/.test(value) || !Number.isFinite(Number(value))) {
        errors.push(spec.label + " must be numeric."); hints.badScore = true;
      } else values[spec.key] = Number(value);
    } else values[spec.key] = value;
  }
  const kind = dataset === "baseline" || dataset === "followup" ? "assessment" : dataset;
  if (kind === "registry" && values.centre) {
    const centre = mapCentre(String(values.centre));
    if (centre) values.centre = centre;
    else errors.push("Unknown centre. Select Nanyang or Bukit Batok.");
  }
  if (dataset === "baseline") values.stage = "baseline";
  if (kind === "assessment") {
    const version = String(values.version ?? "");
    const max = Number(version.split("-")[1]);
    if (!version.startsWith(String(values.instrument) + "-") || !Number.isInteger(values.score) || Number(values.score) < 0 || Number(values.score) > max) {
      errors.push("Use an integer score within the selected instrument and version range."); hints.badScore = true;
    }
  }
  if (kind === "validation" && values.status === "complete" && !values.confirmed) errors.push("Completed reviews need a confirmed at-risk decision.");
  if (kind === "validation" && values.status !== "complete" && values.confirmed) errors.push("Only completed reviews can confirm an at-risk decision.");
  const { id, memberId, date, ...payload } = values;
  if (errors.length) return { errors, hints, row: null };
  return { errors, hints, row: { kind, id: String(id ?? ""), memberId: String(memberId), date: String(date ?? ""), values: payload } satisfies Row };
}

