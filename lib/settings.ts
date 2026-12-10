import { z } from "zod";
import { defaultTargets, isDate, todaySingapore } from "./model";

const threshold = z.object({ improve: z.number().positive().max(30), decline: z.number().positive().max(30) });
const optionalDays = z.number().int().min(1).max(10000).nullable();
const targets = z.object({
  onboarding: z.number().int().min(1).max(100000),
  risk: z.number().min(1).max(100),
  participation: z.number().int().min(1).max(100000),
  health: z.number().min(1).max(100),
});
export const settingsSchema = z.object({
  targets: targets.default(defaultTargets),
  outcomeTargetReference: z.string().trim().max(2000).default(""),
  effectiveDate: z.string().refine(date => isDate(date) && date <= todaySingapore(), "Use today's date or an earlier effective date."),
  approver: z.string().trim().max(120),
  healthTargetConfirmed: z.boolean(),
  onboardingApproved: z.boolean(), onboardingDefinition: z.string().trim().max(2000),
  riskApproved: z.boolean(), riskDefinition: z.string().trim().max(2000),
  inconclusive: z.enum(["pending","exclude","include"]), latestPredictionApproved: z.boolean(),
  participationApproved: z.boolean(), participationDefinition: z.string().trim().max(2000),
  minSessions: z.number().int().min(1).max(500).nullable(),
  outcomeApproved: z.boolean(), outcomeDefinition: z.string().trim().max(2000),
  requiredDomains: z.array(z.enum(["MMSE","SPPB"])).min(1).max(2).refine(types => types.length === new Set(types).size),
  requireAll: z.boolean(), success: z.enum(["either","all"]), declineDisqualifies: z.boolean(),
  followupMinDays: optionalDays, followupMaxDays: optionalDays, riskDueDays: optionalDays,
  thresholds: z.object({ MMSE: threshold.optional(), SPPB: threshold.optional(), GDS: threshold.optional() }),
}).superRefine((value, ctx) => {
  const reject = (message: string) => ctx.addIssue({ code: "custom", message });
  if ((value.followupMinDays === null) !== (value.followupMaxDays === null)) reject("Set both follow-up window limits.");
  if (value.followupMinDays !== null && value.followupMaxDays !== null && value.followupMinDays > value.followupMaxDays) reject("The minimum follow-up days must be at most the maximum.");
  if (value.onboardingApproved && !value.onboardingDefinition) reject("Enter the approved onboarding definition.");
  if (value.participationApproved && !value.participationDefinition) reject("Enter the approved participation definition, including whether a minimum applies.");
  if (value.riskApproved && (!value.riskDefinition || !value.latestPredictionApproved || value.inconclusive === "pending")) reject("Record the approved at-risk, prediction and inconclusive rules before approval.");
  if (value.targets.health !== defaultTargets.health && !value.outcomeTargetReference) reject("Record the funding team’s confirmation before changing the health outcome target.");
  if (value.outcomeApproved && (!value.outcomeDefinition || value.followupMinDays === null || value.followupMaxDays === null ||
    !value.requiredDomains.every(domain => value.thresholds[domain]))) reject("Record the outcome definition, follow-up window and required thresholds before approval.");
  const anyApproved = value.onboardingApproved || value.riskApproved || value.participationApproved || value.outcomeApproved;
  if (anyApproved && !value.approver) reject("Record who approved the definition (name and role) before marking any definition approved.");
  if (value.healthTargetConfirmed && !value.approver) reject("Record who confirmed the L’Harmoni health outcome target.");
});
