import { canonicalCentre, centres, defaultMethodology, defaultTargets, fmtInt, domains, instruments, mapCentre, outcomeInstruments, tiers, todaySingapore, tools, type Dataset, type Instrument, type Methodology, type Project, type Row, type Scope } from "./model";

export type Status = "Target achieved" | "Below target" | "Not available" | "Definition pending" | "Provisional";
export type Kpi = {
  id: string; label: string; actual: number | null; target: number; numerator: number | null;
  denominator: number | null; excluded: number; pending: number; availability: "available" | "unavailable";
  status: Status; approval: "approved" | "pending"; calculationDate: string; effectiveDate: string; version: number; scope: "Project cumulative";
  formula: string; included: string; excludedRule: string; limitations: string;
  /** True only when the definition is approved through Settings. Until then the
   *  KPI is provisional and must never be presented as funding-ready. */
  fundingReady: boolean;
  /** True for the L'Harmoni health KPI while the 60%-vs-80% target dispute is unresolved. */
  targetDisputed: boolean;
};
export type Point = { label: string; count: number; color?: string };
export const percent = (n: number, d: number) => d > 0 ? 100 * n / d : null;
const unique = (rows: Row[]) => new Set(rows.map(r => r.memberId));
const latestFirst = (a: Row, b: Row) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id);
const latest = (rows: Row[]) => [...new Map([...rows].sort((a,b) => latestFirst(b,a)).map(r => [r.memberId, r])).values()];
const group = <K,T>(rows: T[], key: (row: T) => K) => {
  const groups = new Map<K, T[]>();
  for (const row of rows) {
    const k = key(row);
    const list = groups.get(k);
    if (list) list.push(row);
    else groups.set(k, [row]);
  }
  return groups;
};
const avg = (scores: number[]) => scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : null;
const daySpan = (start: string, end: string) => (Date.parse(end) - Date.parse(start)) / 86_400_000;
const values = (row: Row, name: string) => String(row.values[name] ?? "");
const score = (row: Row) => Number(row.values.score);
const within = (row: Row, scope: Scope) => (!scope.from || row.date >= scope.from) && (!scope.to || row.date <= scope.to);
const dateProject = (rows: Row[], cutoff: string) => rows.filter(r => r.date <= cutoff);

function measure(input: Omit<Kpi, "availability" | "status" | "calculationDate" | "effectiveDate" | "version" | "scope" | "fundingReady">, methods: Methodology, now: string): Kpi {
  const { actual, target, approval } = input;
  const status = actual === null ? (approval === "pending" ? "Definition pending" : "Not available") :
    approval === "pending" ? "Provisional" : actual >= target ? "Target achieved" : "Below target";
  return { ...input, status, fundingReady: approval === "approved",
    availability: actual === null ? "unavailable" : "available", calculationDate: now, effectiveDate: methods.effectiveDate, version: methods.version, scope: "Project cumulative" };
}

function analyseRisk(predictions: Row[], validations: Row[]) {
  const predictionsBySenior = latest(predictions);
  const flags = predictionsBySenior.filter(r => r.values.flagged === true);
  const reviewsByPrediction = new Map([...validations].sort((a,b) => latestFirst(b,a)).map(r => [values(r, "predictionId"), r]));
  const counts = { yes: 0, no: 0, inconclusive: 0, pending: 0, review: 0 };
  const agreement = [0,0,0,0,0];
  const staff: Row[] = [];
  const awaiting: Row[] = [];
  for (const prediction of flags) {
    const review = reviewsByPrediction.get(prediction.id);
    if (!review || review.values.status === "pending") {
      counts.pending++;
      agreement[3]++;
      awaiting.push(prediction);
      continue;
    }
    if (review.values.status === "review") {
      counts.review++;
      agreement[3]++;
      awaiting.push(prediction);
      continue;
    }
    if (review.values.status === "inconclusive") counts.inconclusive++;
    else if (review.values.confirmed === "yes") counts.yes++;
    else counts.no++;
    const aiTier = tiers.findIndex(tier => tier === prediction.values.tier);
    const staffTier = tiers.findIndex(tier => tier === review.values.staffTier);
    if (review.values.status !== "complete" || aiTier < 0 || staffTier < 0) agreement[4]++;
    else agreement[aiTier === staffTier ? 0 : aiTier > staffTier ? 1 : 2]++;
    if (review.values.status === "complete") staff.push(review);
  }
  const colors = ["mint", "teal", "amber", "grey"];
  const tierLabels = ["Low risk", "Moderate risk", "High risk", "Unclassified"];
  function distribution(rows: Row[], field: string) {
    const counts = [0,0,0,0];
    for (const row of rows) {
      const index = tiers.findIndex(tier => tier === row.values[field]);
      counts[index < 0 ? 3 : index]++;
    }
    return tierLabels.map((label, i) => ({ label, count: counts[i], color: colors[i] }));
  }
  return { total: flags.length, ...counts, awaiting, distribution: distribution(predictionsBySenior, "tier"),
    staffDistribution: distribution(staff, "staffTier"),
    agreement: ["Risk tier appropriate", "AI risk tier too high", "AI risk tier too low", "Pending review", "Insufficient information"].map((label,i) =>
      ({ label, count: agreement[i], color: ["green","amber","red","blue","grey"][i] })),
  };
}

function analyseStudy(rows: Row[], assessments: Row[], scope: Scope) {
  const enrolled = latest(rows);
  const members = new Map(enrolled.filter(r => r.values.eligible !== false).map(r => [r.memberId, r]));
  const valid = assessments.filter(r => r.values.valid === true);
  // Health outcomes are scoped to Member IDs already imported into the
  // dashboard: an assessment only counts if its Member ID is in the study
  // enrolment (imported records). Member IDs not in the dashboard are
  // ignored — they are never counted as missing or failed.
  const eligible = valid.filter(r => {
    const study = members.get(r.memberId);
    return study && (r.values.stage === "baseline" || r.date >= study.date);
  });
  const stageCounts = ["baseline","year1","year2","year3"].map(stage =>
    unique(eligible.filter(r => r.values.stage === stage && within(r, scope))).size);
  return { members, eligible, stageCounts, ineligible: enrolled.length - members.size };
}

function analyseOutcomes(study: ReturnType<typeof analyseStudy>, scope: Scope, methods: Methodology, cutoff: string) {
  const bySenior = group(study.eligible, r => r.memberId);
  const required = methods.requiredDomains;
  const canPair = methods.followupMinDays !== null && methods.followupMaxDays !== null;
  const canClassify = canPair && required.every(domain => methods.thresholds[domain]);
  let successCount = 0, comparable = 0, awaiting = 0, due = 0, incomplete = 0, missingBaseline = 0, outside = 0, missingFollowup = 0, validFollowup = 0;
  const aggregates = outcomeInstruments.map(type => ({
    type, baseline: [] as number[], followup: [] as number[], versions: new Set<string>(), classes: [0, 0, 0, 0],
  }));
  for (const [memberId, enrollment] of study.members) {
    const records = bySenior.get(memberId) ?? [];
    const baseline = records.filter(r => r.values.stage === "baseline");
    const firstAnnual = records.filter(r => r.values.stage === "year1" && within(r, scope));
    const results = new Map<Instrument, number>();
    const paired = new Set<Instrument>();
    for (const entry of aggregates) {
      const baselines = baseline.filter(r => r.values.instrument === entry.type).sort((a,b) => latestFirst(b,a));
      const followups = firstAnnual.filter(r => r.values.instrument === entry.type).sort((a,b) => latestFirst(b,a));
      // Match the earliest recorded baseline and the first eligible follow-up for its version.
      const base = baselines[0];
      const follow = base && canPair && followups.find(r => r.values.version === base.values.version && r.date > base.date &&
        daySpan(base.date, r.date) >= methods.followupMinDays! && daySpan(base.date, r.date) <= methods.followupMaxDays!);
      if (!base || !follow) { entry.classes[3]++; continue; }
      paired.add(entry.type);
      entry.versions.add(values(base, "version"));
      entry.baseline.push(score(base));
      entry.followup.push(score(follow));
      const threshold = methods.thresholds[entry.type];
      if (!threshold) { entry.classes[3]++; continue; }
      const delta = (score(follow) - score(base)) * (entry.type === "GDS" ? -1 : 1);
      const classification = delta > 0 && delta >= threshold.improve ? 0 : delta < 0 && -delta >= threshold.decline ? 2 : 1;
      entry.classes[classification]++;
      results.set(entry.type, classification);
    }
    const requiredPairs = required.filter(type => paired.has(type));
    const meetsPairs = methods.requireAll ? requiredPairs.length === required.length : requiredPairs.length > 0;
    const requiredBaseline = required.filter(type => baseline.some(r => r.values.instrument === type));
    const meetsBaseline = methods.requireAll ? requiredBaseline.length === required.length : requiredBaseline.length > 0;
    if (meetsPairs) validFollowup++;
    else {
      incomplete++;
      if (!meetsBaseline) missingBaseline++;
      else if (!firstAnnual.some(r => required.includes(r.values.instrument as "MMSE" | "SPPB"))) missingFollowup++;
      else outside++;
    }
    if (!firstAnnual.some(r => required.includes(r.values.instrument as "MMSE" | "SPPB"))) awaiting++;
    if (!meetsPairs && meetsBaseline && canPair) {
      const dates = requiredBaseline.map(type => baseline.filter(r => r.values.instrument === type).sort((a,b) => latestFirst(b,a))[0].date).sort();
      const reference = (methods.requireAll ? dates.at(-1) : dates[0]) ?? enrollment.date;
      if (daySpan(reference, cutoff) >= methods.followupMinDays!) due++;
    }
    if (!canClassify || !meetsPairs) continue;
    comparable++;
    const classifications = required.map(type => results.get(type)).filter(result => result !== undefined);
    const passes = methods.success === "either" ? classifications.some(result => result < 2) : classifications.every(result => result < 2);
    if (passes && !(methods.declineDisqualifies && classifications.includes(2))) successCount++;
  }
  return { canPair, canClassify, successCount, comparable, validFollowup, awaiting, due, incomplete, missingBaseline, missingFollowup, outside,
    domains: aggregates.map(entry => {
      const mixedVersions = entry.versions.size > 1;
      const classes = mixedVersions ? [0,0,0,study.members.size] : entry.classes;
      return {
        type: entry.type, label: domains[entry.type], paired: entry.baseline.length, mixedVersions,
        baseline: mixedVersions ? null : avg(entry.baseline), followup: mixedVersions ? null : avg(entry.followup),
        change: mixedVersions ? null : avg(entry.followup.map((value,i) => value - entry.baseline[i])),
        outcomes: classes.map((count,i) => ({ count, label: ["Improved","Maintained","Declined","Unclassified"][i], color: ["green","blue","red","grey"][i] })),
      };
    }),
  };
}

export function calculate(project: Project, input: Row[], scope: Scope = {}, methods = defaultMethodology, now = todaySingapore()) {
  const rows = dateProject(input, now);
  const byKind = group(rows, r => r.kind);
  const kind = (name: Dataset) => byKind.get(name) ?? [];
  const registry = kind("registry").map(row => ({ ...row, values: { ...row.values, centre: canonicalCentre(values(row,"centre")) ?? values(row,"centre") } }));
  // The unresolved dispute is specifically 60% (code/brief) versus 80% (live
  // dashboard). Bond confirmed 60% on 10 Dec 2026, so 60% is the confirmed
  // target — but an 80% target with no funding-team reference in Settings is
  // still treated as the disputed figure and shown provisionally at 60% until
  // the funding team records its reference. Any other target set through
  // Settings is shown as set (Settings itself requires the reference when the
  // health target is changed).
  const healthTargetPending = project === "lharmoni" && methods.targets.health === 80 && !methods.outcomeTargetReference.trim();
  const targets = { ...methods.targets, health: healthTargetPending ? defaultTargets.health : methods.targets.health };
  const enrolments = kind("study");
  const selectedCentre = scope.centre && (canonicalCentre(scope.centre) ?? scope.centre);
  const members = new Set(registry.filter(r => !selectedCentre || r.values.centre === selectedCentre).map(r => r.memberId));
  const cutoff = scope.to && scope.to < now ? scope.to : now;
  const cohortMembers = unique(latest(enrolments.filter(r => r.date <= cutoff)).filter(r => r.values.cohort === scope.cohort && r.values.eligible !== false));
  const scoped = (rows: Row[]) => rows.filter(r => (!scope.centre || members.has(r.memberId)) && (!scope.cohort || cohortMembers.has(r.memberId)));
  const attendance = kind("participation");
  const attendancePeriod = scoped(attendance).filter(r => within(r, scope));
  const participated = attendance.filter(r => r.values.attendance === "attended" && r.values.qualifying === true);
  const sessionsPerSenior = group(participated, r => r.memberId);
  const participants = [...sessionsPerSenior.values()].filter(records =>
    methods.minSessions === null || new Set(records.map(r => r.values.sessionId).filter(Boolean)).size >= methods.minSessions).length;
  const onboarding = kind("onboarding");
  const onboarded = unique(onboarding.filter(r => r.values.qualified === true)).size;
  const totalRisk = analyseRisk(kind("prediction"), kind("validation"));
  const reportRisk = analyseRisk(scoped(kind("prediction")).filter(r => within(r, scope)), scoped(kind("validation")).filter(r => !scope.to || r.date <= scope.to));
  const includeInconclusive = methods.inconclusive === "include";
  const assessed = totalRisk.yes + totalRisk.no + (includeInconclusive ? totalRisk.inconclusive : 0);
  const totalStudy = analyseStudy(enrolments, kind("assessment"), {});
  const study = analyseStudy(scoped(enrolments).filter(r => r.date <= cutoff), scoped(kind("assessment")).filter(r => r.date <= cutoff), scope);
  const allOutcomes = analyseOutcomes(totalStudy, {}, methods, now);
  const outcomes = analyseOutcomes(study, scope, methods, cutoff);
  const riskApproved = methods.riskApproved && methods.latestPredictionApproved && (methods.inconclusive !== "pending" || !totalRisk.inconclusive);
  const kpis = project === "april" ? [
    measure({ id: "onboarding", label: "Senior Onboarding", actual: onboarding.length ? onboarded : null, target: targets.onboarding,
      numerator: onboarding.length ? onboarded : null, denominator: targets.onboarding, excluded: unique(onboarding).size - onboarded, pending: 0,
      targetDisputed: false,
      approval: methods.onboardingApproved ? "approved" : "pending", formula: "Unique qualified seniors ÷ " + fmtInt(targets.onboarding) + " × 100",
      included: "A senior counts when their Member ID is in the imported APRIL onboarding records and the record is marked qualifying. Count each Member ID once.", excludedRule: "Records marked non-qualifying and repeated Member IDs. Member IDs not imported into the dashboard are ignored, not counted.",
      limitations: methods.onboardingDefinition || "Qualifying records use the imported confirmation flag. The official onboarding definition awaits approval.",
    }, methods, now),
    measure({ id: "risk", label: "Risk Identification Validation", actual: percent(totalRisk.yes, assessed), target: targets.risk,
      numerator: kind("prediction").length ? totalRisk.yes : null, denominator: kind("prediction").length ? assessed : null, excluded: includeInconclusive ? 0 : totalRisk.inconclusive,
      pending: totalRisk.pending + totalRisk.review, targetDisputed: false, approval: riskApproved ? "approved" : "pending",
      formula: "Confirmed at-risk seniors ÷ eligible assessed AI-flagged seniors × 100",
      included: "Use the latest AI prediction per senior and the latest staff review of that prediction. Staff confirm at-risk status independently of tier agreement.",
      excludedRule: "Pending and review cases are excluded. Inconclusive cases are " + (includeInconclusive ? "included as unconfirmed." : "excluded.") ,
      limitations: [methods.riskDefinition || "The at-risk definition awaits approval.", methods.latestPredictionApproved ? "" : "The latest-prediction rule awaits approval.", methods.inconclusive === "pending" ? "Treatment of inconclusive cases awaits confirmation." : ""].filter(Boolean).join(" "),
    }, methods, now),
  ] : [
    measure({ id: "participation", label: "Programme Participation", actual: attendance.length ? participants : null, target: targets.participation,
      numerator: attendance.length ? participants : null, denominator: targets.participation, excluded: unique(attendance).size - participants, pending: 0,
      targetDisputed: false,
      approval: methods.participationApproved ? "approved" : "pending", formula: "Unique qualifying participants ÷ " + fmtInt(targets.participation) + " × 100",
      included: methods.minSessions === null ? "Every programme in the supplied records counts as a L'Harmoni programme — no separate programme list or category flag is required. Attended participation records explicitly marked qualifying, counted once per Member ID." :
        "Every programme in the supplied records counts as a L'Harmoni programme. Qualifying attendance with at least " + methods.minSessions + " distinct recorded sessions per Member ID.",
      excludedRule: "Non-attendance, records marked non-qualifying and seniors below a configured minimum. Member IDs not imported into the dashboard are ignored, not counted.",
      limitations: methods.participationDefinition || "The qualifying participation definition and whether a minimum applies await approval.",
    }, methods, now),
    measure({ id: "health", label: "Health Outcome Achievement", actual: percent(allOutcomes.successCount, allOutcomes.comparable), target: targets.health,
      numerator: allOutcomes.canClassify && totalStudy.members.size ? allOutcomes.successCount : null,
      denominator: allOutcomes.canClassify && totalStudy.members.size ? allOutcomes.comparable : null,
      excluded: allOutcomes.incomplete + totalStudy.ineligible, pending: allOutcomes.awaiting,
      targetDisputed: !methods.healthTargetConfirmed,
      approval: !healthTargetPending && methods.outcomeApproved ? "approved" : "pending", formula: "Eligible tracked seniors with improved or maintained outcomes ÷ eligible tracked seniors with comparable assessments × 100",
      included: "One result per study senior, and only for Member IDs already imported into the dashboard. Compare the earliest baseline with the first eligible same-version year-one follow-up. Member IDs not in the dashboard are ignored — never counted as missing or failed.",
      excludedRule: "Ineligible enrolments, missing pairs and out-of-window or version-mismatched pairs. GDS is supplementary.",
      limitations: [healthTargetPending ? "Funding team confirmation is pending for the reported 60% versus 80% target discrepancy." : "Target confirmed in Settings. " + methods.outcomeTargetReference, methods.outcomeDefinition, methods.requiredDomains.join(" + ") + (methods.requireAll ? " all required." : " at least one required."),
        methods.success === "either" ? "Improvement or maintenance in either domain qualifies." : "All comparable required domains must improve or maintain.",
        methods.declineDisqualifies ? "A decline in a comparable required domain disqualifies." : "A decline in another domain has no separate veto.",
        allOutcomes.canPair ? "Annual window: " + methods.followupMinDays + "–" + methods.followupMaxDays + " days from baseline." : "Annual follow-up window awaits configuration.",
        methods.requiredDomains.map(domain => methods.thresholds[domain] ? domain + " thresholds: improvement ≥ " + methods.thresholds[domain]?.improve + ", decline ≥ " + methods.thresholds[domain]?.decline + " points." : domain + " thresholds await configuration.").join(" ")].filter(Boolean).join(" "),
    }, methods, now),
  ];
  const scopedRegistry = scoped(registry);
  const overviewMembers = unique(scopedRegistry);
  const assessments = scoped(kind("assessment")).filter(r => within(r, scope) && r.values.valid === true);
  const assessmentOverview = instruments.map(type => {
    const results = latest(assessments.filter(r => r.values.instrument === type));
    const versions = [...new Set(results.map(r => values(r, "version")))];
    return { type, assessed: results.length, missing: Math.max(0, overviewMembers.size - results.length), coverage: percent(results.length, overviewMembers.size),
      average: versions.length === 1 ? avg(results.map(score)) : null, mixedVersions: versions.length > 1,
    };
  });
  const programme = [...group(attendancePeriod.filter(r => r.values.attendance === "attended"), r => values(r, "category"))].map(([label, records]) =>
    ({ label, count: unique(records).size, entries: records.length, sessions: new Set(records.map(r => r.values.sessionId).filter(Boolean)).size || null }))
    .sort((a,b) => b.count - a.count || a.label.localeCompare(b.label));
  const trends = instruments.flatMap(type => {
    const records = assessments.filter(r => r.values.instrument === type && study.members.has(r.memberId));
    return [...group(records, r => values(r, "version"))].map(([version, list]) => ({
      type, version, periods: [...group(list, r => r.date.slice(0,4))].sort(([a],[b]) => a.localeCompare(b)).map(([label, entries]) => {
        const bySenior = latest(entries);
        return { label, average: avg(bySenior.map(score))!, count: bySenior.length };
      }),
    })).filter(series => series.periods.length > 1);
  });
  const studyTotal = study.members.size;
  const riskPresent = scoped(kind("prediction")).some(r => within(r, scope));
  const reviewable = reportRisk.agreement.slice(0,3).reduce((sum, row) => sum + row.count, 0);
  const overdue = methods.riskDueDays === null ? null : reportRisk.awaiting.filter(r => daySpan(r.date, cutoff) > methods.riskDueDays!).length;
  const insights = kpis.map(kpi => ({
    tone: kpi.status === "Target achieved" ? "green" : kpi.status === "Not available" ? "grey" : "amber",
    title: kpi.label,
    body: kpi.actual === null ? (kpi.status === "Definition pending" ? "Review the methodology and load eligible records to establish a result." : "No eligible records are available for this KPI.") :
      kpi.status + (kpi.actual < kpi.target ? " · " + (kpi.target - kpi.actual).toLocaleString("en-SG", { maximumFractionDigits: 2, minimumFractionDigits: kpi.id === "risk" || kpi.id === "health" ? 1 : 0 }) +
      (kpi.id === "risk" || kpi.id === "health" ? " percentage points below target." : " seniors remaining to target.") : " · Meets the numerical target."),
  }));
  if (project === "april" && riskPresent) {
    if (reportRisk.pending + reportRisk.review) insights.push({ tone: "amber", title: "Assessment backlog",
      body: (reportRisk.pending + reportRisk.review) + " flagged seniors await assessment or review. Assign pending cases to staff." });
    const over = reportRisk.agreement[1].count;
    const under = reportRisk.agreement[2].count;
    if (over || under) insights.push({ tone: "blue", title: "Risk tier differences", body: over + " overestimated and " + under + " underestimated tiers. Review disagreements alongside staff assessments." });
    if (assessed > 0 && assessed < 30) insights.push({ tone: "grey", title: "Limited evidence", body: "The cumulative validation denominator includes " + assessed + " seniors. Interpret changes cautiously." });
    const missing = assessmentOverview.filter(item => item.missing).map(item => item.type + " " + item.missing);
    if (missing.length) insights.push({ tone: "amber", title: "Assessment gaps", body: "Missing valid assessments in this view: " + missing.join(", ") + "." });
  }
  if (project === "lharmoni" && studyTotal) {
    if (outcomes.incomplete) insights.push({ tone: "amber", title: "Follow-up gaps", body: outcomes.incomplete + " study seniors lack required comparable results. Review the assessment completion breakdown." });
    for (const entry of outcomes.domains.filter(item => item.paired)) {
      insights.push({ tone: "blue", title: entry.type + " paired outcomes",
        body: entry.outcomes[0].count + " improved, " + entry.outcomes[2].count + " declined and " + entry.outcomes[3].count + " unclassified across the selected study cohort. Review declines by domain." });
    }
  }
  const reportAssessed = reportRisk.yes + reportRisk.no + reportRisk.inconclusive;
  return {
    project, scope, kpis, healthTargetPending, methods, insights, recordCount: input.length,
    targetDiscrepancy: null, // Health target confirmed at 60% by Bond, 10 Dec 2026 — the earlier 60%-vs-80% dispute is resolved.
    filters: { centres: [...new Set(registry.map(r => mapCentre(values(r,"centre"))).filter((centre): centre is typeof centres[number] => centre !== null))].sort(),
      cohorts: [...new Set(enrolments.map(r => values(r,"cohort")).filter(Boolean))].sort() },
    risk: { total: riskPresent ? reportRisk.total : null, assessed: riskPresent ? reportAssessed : null,
      pending: riskPresent ? reportRisk.pending : null, review: riskPresent ? reportRisk.review : null,
      completion: percent(reportAssessed, reportRisk.total), overdue: riskPresent ? overdue : null,
      distribution: reportRisk.distribution, staffDistribution: reportRisk.staffDistribution, agreement: reportRisk.agreement,
      classified: reportRisk.distribution.slice(0,3).reduce((sum, row) => sum + row.count, 0),
      exact: percent(reportRisk.agreement[0].count, reviewable), over: percent(reportRisk.agreement[1].count, reviewable), under: percent(reportRisk.agreement[2].count, reviewable),
      breakdown: [
        { label: "AI-flagged seniors", value: totalRisk.total }, { label: "Completed eligible assessments", value: assessed },
        { label: "Confirmed at-risk", value: totalRisk.yes }, { label: "Confirmed not at-risk", value: totalRisk.no },
        { label: "Inconclusive assessments", value: totalRisk.inconclusive }, { label: "Pending assessment", value: totalRisk.pending },
        { label: "Requires review", value: totalRisk.review },
      ].map(row => ({ ...row, value: kind("prediction").length ? row.value : null })),
    },
    assessmentOverview, registered: overviewMembers.size || null,
    study: { total: scoped(enrolments).some(r => r.date <= cutoff) ? studyTotal : null, stages: study.stageCounts, ongoingBaselineGap: studyTotal -
      unique(study.eligible.filter(r => r.values.stage === "baseline")).size,
      outstanding: studyTotal - unique(study.eligible.filter(r => r.values.stage === "year1")).size },
    outcomes, programme, trends,
    adoption: tools.map(label => ({ label, count: scoped(kind("usage")).filter(r => r.values.tool === label && within(r, scope)).length })),
    quality: { missingBaseline: totalStudy.members.size ? (project === "april" ? totalStudy.members.size - totalStudy.stageCounts[0] : allOutcomes.missingBaseline) : null,
      missingFollowup: totalStudy.members.size ? (project === "april" ? totalStudy.members.size - totalStudy.stageCounts[1] : allOutcomes.missingFollowup) : null,
      unreviewed: kind("prediction").length ? totalRisk.pending + totalRisk.review : null, unconfirmed: kpis.filter(k => k.approval === "pending").length,
      excludedOutcome: { ineligible: totalStudy.ineligible, missingBaseline: allOutcomes.missingBaseline, missingFollowup: allOutcomes.missingFollowup, outsideOrIncomplete: allOutcomes.outside } },
  };
}
export type Analytics = ReturnType<typeof calculate>;

