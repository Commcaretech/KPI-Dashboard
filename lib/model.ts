export const projects = ["april", "lharmoni"] as const;
export type Project = typeof projects[number];
export const projectInfo = {
  april: {
    name: "Project APRIL", short: "APRIL", focus: "Risk identification & personalised care",
    full: "AI-Driven Outcome Tracking and Personalised Care Planning System for Active Ageing Centres",
    description: "Identify seniors at risk of decline early and support AAC staff in developing personalised care plans.",
    components: ["AI-supported Active Ageing Plans", "AI Content Generator", "APRIL Buddy"],
  },
  lharmoni: {
    name: "Project L’Harmoni", short: "L’Harmoni", focus: "Preventive healthcare & healthy ageing",
    full: "Personalised, Small-Group and Preventive Healthcare AAC Extension for Seniors with Physical, Cognitive and Emotional Support Needs",
    description: "Support pre-frail seniors in maintaining or improving their well-being through personalised small-group programmes.",
    components: ["Physical rehabilitation", "Strength preservation", "Emotional wellness", "Small-group activities", "Regular assessments"],
  },
} satisfies Record<Project, object>;

export const instruments = ["SPPB", "MMSE", "GDS"] as const;
export type Instrument = typeof instruments[number];
export const domains = {
  SPPB: "Physical performance", MMSE: "Cognitive functioning", GDS: "Emotional well-being",
};
export const tiers = ["low", "moderate", "high"] as const;
export const stages = ["baseline", "year1", "year2", "year3", "other"] as const;
export const tools = ["Active Ageing Plans", "AI Content Generator", "APRIL Buddy"] as const;
export type Scope = { from?: string; to?: string; centre?: string; cohort?: string };
export type Row = { id: string; memberId: string; date: string; kind: Dataset; values: Record<string, string | boolean | number>; revision?: number };
export const datasetNames = {
  registry: "Senior registry", assessment: "Assessment records", study: "Outcome study enrolment",
  onboarding: "Onboarding records", prediction: "AI risk predictions", validation: "Staff risk validation",
  usage: "APRIL tool usage", participation: "Programme participation / attendance",
  baseline: "Baseline assessments", followup: "Follow-up assessments",
} as const;
export type ImportDataset = keyof typeof datasetNames;
export type Dataset = Exclude<ImportDataset, "baseline" | "followup">;
export const projectDatasets: Record<Project, ImportDataset[]> = {
  april: ["registry", "onboarding", "prediction", "validation", "assessment", "study", "usage"],
  lharmoni: ["registry", "participation", "assessment", "baseline", "followup", "study"],
};
export type Threshold = { improve: number; decline: number };
export const defaultTargets = { onboarding: 1000, risk: 80, participation: 1000, health: 60 };
export const centreRegistry = ["Tzu Chi SEEN @ Bukit Batok", "Tzu Chi SEEN @ Nanyang"] as const;
export function centreNames(centre: typeof centreRegistry[number]) {
  const location = centre.split(" @ ")[1].toLowerCase();
  return [location, "seen @ " + location, centre.toLowerCase()];
}
export function canonicalCentre(value: string) {
  const name = value.trim().toLowerCase();
  return centreRegistry.find(centre => centreNames(centre).includes(name));
}
export type Methodology = {
  targets: typeof defaultTargets; outcomeTargetReference: string;
  version: number; effectiveDate: string; onboardingApproved: boolean; onboardingDefinition: string;
  riskApproved: boolean; riskDefinition: string; inconclusive: "pending" | "exclude" | "include";
  latestPredictionApproved: boolean;
  participationApproved: boolean; participationDefinition: string; minSessions: number | null;
  outcomeApproved: boolean; outcomeDefinition: string;
  requiredDomains: ("MMSE" | "SPPB")[]; requireAll: boolean; success: "either" | "all";
  declineDisqualifies: boolean; followupMinDays: number | null; followupMaxDays: number | null;
  riskDueDays: number | null; thresholds: Partial<Record<Instrument, Threshold>>;
};
export const defaultMethodology: Methodology = {
  targets: defaultTargets, outcomeTargetReference: "",
  version: 0, effectiveDate: "", onboardingApproved: false, onboardingDefinition: "",
  riskApproved: false, riskDefinition: "", inconclusive: "pending", latestPredictionApproved: false,
  participationApproved: false, participationDefinition: "", minSessions: null,
  outcomeApproved: false, outcomeDefinition: "", requiredDomains: ["SPPB", "MMSE"], requireAll: true,
  success: "either", declineDisqualifies: true, followupMinDays: null, followupMaxDays: null,
  riskDueDays: null, thresholds: {},
};
export const emptyScope: Scope = {};
export function todaySingapore(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Singapore", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
export function isDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;
}
export const fmtInt = (n: number | null) => n === null ? "—" : new Intl.NumberFormat("en-SG").format(n);
export const fmtPct = (n: number | null) => n === null ? "—" : new Intl.NumberFormat("en-SG", { maximumFractionDigits: 1 }).format(n) + "%";
export const fmtScore = (n: number | null) => n === null ? "—" : new Intl.NumberFormat("en-SG", { maximumFractionDigits: 2 }).format(n);
export const fmtDay = (date?: string | null) => date ? new Intl.DateTimeFormat("en-SG", {
  dateStyle: "medium", timeZone: "Asia/Singapore",
}).format(new Date(date)) : "No imports yet";
export function reportingLabel(scope: Scope) {
  return scope.from && scope.to ? fmtDay(scope.from) + " – " + fmtDay(scope.to) :
    scope.from ? "From " + fmtDay(scope.from) : scope.to ? "Through " + fmtDay(scope.to) : "All dates";
}

