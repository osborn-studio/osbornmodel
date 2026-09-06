import { z } from "zod";
import { boundedNumber, contextShape, date, ensureAtCutoff, output, Row, sourceId, syntheticContext, text, timestamp, validateSources } from "./common";

const observationSchema = z.object({
  indicatorId: sourceId, name: text, observationDate: date,
  frequency: z.enum(["daily", "monthly", "quarterly", "annual"]), unit: text,
  seasonalBasis: z.enum(["seasonally_adjusted", "not_adjusted", "unknown"]),
  releaseAt: timestamp, vintageAt: timestamp, value: boundedNumber, sourceId,
  consensus: z.object({ value: boundedNumber, asOf: timestamp, sourceId }).strict().optional(),
}).strict();
export const macroInputSchema = z.object({ ...contextShape, observations: z.array(observationSchema).min(1).max(2000) }).strict();
export type MacroInput = z.infer<typeof macroInputSchema>;
const macroSample: MacroInput = {
  ...syntheticContext,
  observations: [
    { indicatorId: "synthetic-cpi", name: "Invented inflation", observationDate: "2026-01-31", frequency: "monthly", unit: "percent", seasonalBasis: "not_adjusted", releaseAt: "2026-02-01T13:30:00Z", vintageAt: "2026-02-01T13:30:00Z", value: 3, sourceId: "synthetic", consensus: { value: 2.8, asOf: "2026-02-01T12:00:00Z", sourceId: "synthetic" } },
    { indicatorId: "synthetic-cpi", name: "Invented inflation", observationDate: "2026-01-31", frequency: "monthly", unit: "percent", seasonalBasis: "not_adjusted", releaseAt: "2026-02-01T13:30:00Z", vintageAt: "2026-03-01T13:30:00Z", value: 3.1, sourceId: "synthetic" },
  ],
};
export const macroTracker = {
  id: "finance.macro-tracker", version: "2.0.0", inputSchema: macroInputSchema, sample: macroSample,
  calculate(raw: unknown) {
    const input = macroInputSchema.parse(raw);
    validateSources(input, input.observations.flatMap(o => [o.sourceId, ...(o.consensus ? [o.consensus.sourceId] : [])]));
    const groups = new Map<string, MacroInput["observations"]>();
    for (const observation of input.observations) {
      if (Date.parse(observation.vintageAt) < Date.parse(observation.releaseAt)) throw new Error("prerelease_vintage");
      if (Date.parse(`${observation.observationDate}T00:00:00Z`) > Date.parse(observation.releaseAt)) throw new Error("release_before_observation_period");
      ensureAtCutoff(observation.vintageAt, input.asOf);
      if (observation.consensus) ensureAtCutoff(observation.consensus.asOf, input.asOf);
      const key = `${observation.indicatorId}|${observation.observationDate}`;
      groups.set(key, [...(groups.get(key) ?? []), observation]);
    }
    const summaries: Row[] = []; const vintages: Row[] = [];
    for (const key of [...groups.keys()].sort()) {
      const values = groups.get(key)!.sort((a, b) => Date.parse(a.vintageAt) - Date.parse(b.vintageAt));
      const first = values[0]; const last = values.at(-1)!;
      if (new Set(values.map(v => Date.parse(v.vintageAt))).size !== values.length) throw new Error("duplicate_vintage");
      for (const value of values) {
        if (value.name !== first.name || value.frequency !== first.frequency || value.unit !== first.unit || value.seasonalBasis !== first.seasonalBasis || Date.parse(value.releaseAt) !== Date.parse(first.releaseAt)) throw new Error("incompatible_vintage_basis: name, frequency, unit, seasonal basis and initial release must match");
      }
      // Surprise is eligible only with an actual initial-release vintage and strictly earlier consensus.
      const initialReleasePresent = Date.parse(first.vintageAt) === Date.parse(first.releaseAt);
      const surpriseStatus = !initialReleasePresent ? "initial_release_missing" : !first.consensus ? "consensus_missing" : Date.parse(first.consensus.asOf) >= Date.parse(first.releaseAt) ? "consensus_not_prerelease" : "eligible";
      const surprise = surpriseStatus === "eligible" ? first.value - first.consensus!.value : null;
      summaries.push({ indicatorId: first.indicatorId, name: first.name, observationDate: first.observationDate, frequency: first.frequency, unit: first.unit, seasonalBasis: first.seasonalBasis, releaseAt: first.releaseAt, firstVintageAt: first.vintageAt, latestVintageAt: last.vintageAt, firstValue: first.value, latestValue: last.value, revision: values.length > 1 ? last.value - first.value : null, revisionBasis: "latest_minus_earliest_supplied", surprise, surpriseStatus, firstSourceId: first.sourceId, latestSourceId: last.sourceId, consensusSourceId: first.consensus?.sourceId ?? null });
      values.forEach(value => vintages.push({ indicatorId: value.indicatorId, observationDate: value.observationDate, frequency: value.frequency, unit: value.unit, seasonalBasis: value.seasonalBasis, releaseAt: value.releaseAt, vintageAt: value.vintageAt, value: value.value, sourceId: value.sourceId, consensusValue: value.consensus?.value ?? null, consensusAsOf: value.consensus?.asOf ?? null, consensusSourceId: value.consensus?.sourceId ?? null }));
    }
    const trendGroups = new Map<string, Row[]>();
    summaries.forEach(row => {
      const key = JSON.stringify([row.indicatorId, row.frequency, row.unit, row.seasonalBasis]);
      trendGroups.set(key, [...(trendGroups.get(key) ?? []), row]);
    });
    const trends: Row[] = [...trendGroups.values()].map(rows => {
      const sorted = [...rows].sort((a, b) => String(a.observationDate).localeCompare(String(b.observationDate), "en"));
      const first = sorted[0], last = sorted.at(-1)!;
      return { indicatorId: first.indicatorId, frequency: first.frequency, unit: first.unit, seasonalBasis: first.seasonalBasis, firstObservationDate: first.observationDate, lastObservationDate: last.observationDate, suppliedPeriods: rows.length, latestVintageLevelChange: rows.length > 1 ? Number(last.latestValue) - Number(first.latestValue) : null, firstSourceId: first.latestSourceId, lastSourceId: last.latestSourceId };
    });
    return output("finance.macro-tracker", input, { observationPeriods: summaries.length, suppliedVintages: vintages.length, eligibleSurprises: summaries.filter(r => r.surpriseStatus === "eligible").length, notificationAction: "none", schedulingAction: "none" }, [{ id: "macro_periods", rows: summaries }, { id: "vintages", rows: vintages }, { id: "trends", rows: trends }], [
      "Supplied vintages only, not a real-time macro feed. Revisions are latest minus earliest supplied; a single vintage has no known revision (null).",
      "Surprise is initial-release value minus strictly prerelease consensus; later consensus or a missing initial-release vintage is ineligible. Values are level differences in the declared unit, not percent growth.",
      "Trend compares latest supplied vintages across observation dates within identical frequency/unit/seasonal basis; not a real-time-vintage backtest, causal inference or scheduled watch service.",
    ]);
  },
};
