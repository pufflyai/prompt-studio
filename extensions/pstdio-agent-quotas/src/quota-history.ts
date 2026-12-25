import { projectRecordId } from "@pstdio/sdk/data";
import type { CommandContext } from "@pstdio/sdk/extensions";
import { forecastLimit } from "./format";
import type { ProviderQuotas, QuotaLimit } from "./shared";

const hour = 3600000;
const retention = 8 * 24 * hour;
export interface SavedSample {
  kind: "quota-sample";
  providerId: string;
  limitId: string;
  resetsAt: string | null;
  at: string;
  usedPercent: number;
}
interface SampleRecord {
  recordId: string;
  value: SavedSample;
}

type Records = CommandContext["storage"]["records"];

const saveSample = async (records: Records, sample: SampleRecord, signal?: AbortSignal) => {
  for (let attempt = 0; attempt < 2; attempt++) {
    signal?.throwIfAborted();
    // A window carries a position even when two devices both see an empty hour.
    const page = await records.query({ kind: "quota", where: { id: sample.recordId }, limit: 1 });
    const value = page.rows[0]?.value as unknown as SavedSample | undefined;
    if (value && Date.parse(value.at) >= Date.parse(sample.value.at)) return { recordId: sample.recordId, value };
    const outcome = await records.commit({
      operationId: records.ids.create(),
      conditional: true,
      observed: page.at,
      edits: [{ kind: "quota", id: sample.recordId, replace: { ...sample.value } }],
    });
    if (outcome.state !== "refused") return sample;
  }
  throw new Error("Quota history changed. Refresh to try again.");
};

const readSamples = async (records: Records, signal?: AbortSignal) => {
  const pages = [];
  let after: string | undefined;
  do {
    signal?.throwIfAborted();
    const page = await records.query({ kind: "quota", limit: 100, after });
    const samples = page.rows.flatMap((row) => {
      const value = row.value as unknown as SavedSample;
      return value.kind === "quota-sample" ? [{ recordId: row.id, value }] : [];
    });
    pages.push({ samples, at: page.at });
    after = page.next ?? undefined;
  } while (after);
  return pages;
};

// Older failed checks could leave only hourly samples. Rebuild one observation, never a mix of reset periods.
const restoreReading = (report: ProviderQuotas, samples: SavedSample[]): ProviderQuotas => {
  if (report.limits.length) return report;
  let latest: string | undefined;
  const limits = new Map<string, QuotaLimit>();
  for (const sample of samples) {
    if (sample.providerId !== report.id || typeof sample.limitId !== "string") continue;
    if (!Number.isFinite(sample.usedPercent) || sample.usedPercent < 0 || sample.usedPercent > 100) continue;
    const time = Date.parse(sample.at);
    const previous = latest ? Date.parse(latest) : -Infinity;
    if (!Number.isFinite(time) || time < previous) continue;
    if (time > previous) limits.clear();
    latest = sample.at;
    limits.set(sample.limitId, {
      id: sample.limitId,
      label: sample.limitId.replace(/[._]/g, " "),
      remainingPercent: 100 - sample.usedPercent,
      resetsAt: sample.resetsAt ?? undefined,
    });
  }
  if (!latest) return report;
  const { id, label, short, icon } = report;
  return { id, label, short, icon, status: "available", checkedAt: latest, limits: [...limits.values()] };
};

export const restoreMeterReading = async (storage: CommandContext["storage"], report: ProviderQuotas) => {
  if (report.limits.length) return report;
  return restoreReading(
    report,
    (await readSamples(storage.records)).flatMap(({ samples }) => samples.map(({ value }) => value)),
  );
};

// Each hourly observation is an independent record; concurrent checks never replace a whole history.
export const saveQuotaHistory = async (
  ctx: Pick<CommandContext, "storage" | "projectId">,
  readings: ProviderQuotas[],
  now = Date.now(),
  signal?: AbortSignal,
  legacy: SavedSample[] = [],
) => {
  const records = ctx.storage.records;
  const pages = await readSamples(records, signal);
  const observations = [...legacy, ...pages.flatMap(({ samples }) => samples.map(({ value }) => value))];
  const reports = readings.map((report) => restoreReading(report, observations));
  const sampleId = (providerId: string, limitId: string, resetsAt: string | null, at: string) =>
    projectRecordId(
      ctx.projectId,
      `quota:${providerId}:${limitId}:${resetsAt ?? "unknown"}:${Math.floor(Date.parse(at) / hour)}`,
    );
  const current = readings.flatMap((report) =>
    report.status === "available"
      ? report.limits.map((limit) => ({
          recordId: sampleId(report.id, limit.id, limit.resetsAt ?? null, report.checkedAt),
          value: {
            kind: "quota-sample" as const,
            providerId: report.id,
            limitId: limit.id,
            resetsAt: limit.resetsAt ?? null,
            at: report.checkedAt,
            usedPercent: 100 - limit.remainingPercent,
          },
        }))
      : [],
  );
  // Age the chart from the observation, so an outage cannot erase its history.
  const cutoffs = new Map(reports.map(({ id, checkedAt }) => [id, Math.min(now, Date.parse(checkedAt)) - retention]));
  const retain = (sample: SavedSample) => Date.parse(sample.at) >= (cutoffs.get(sample.providerId) ?? now - retention);
  const previous = legacy.flatMap((value) =>
    retain(value) ? [{ recordId: sampleId(value.providerId, value.limitId, value.resetsAt, value.at), value }] : [],
  );
  const combined = new Map<string, SampleRecord>();
  for (const sample of [...previous, ...current]) {
    const old = combined.get(sample.recordId);
    if (!old || Date.parse(sample.value.at) > Date.parse(old.value.at)) combined.set(sample.recordId, sample);
  }
  const samples = new Map<string, SavedSample>();
  // Choose the retention window after restoring missing readings. A competing sample can refuse cleanup.
  for (const page of pages) {
    signal?.throwIfAborted();
    const edits = [];
    for (const { recordId, value } of page.samples) {
      if (retain(value)) samples.set(recordId, value);
      else edits.push({ kind: "quota", id: recordId, delete: true as const });
    }
    if (edits.length)
      await records.commit({ operationId: records.ids.create(), conditional: true, observed: page.at, edits });
  }
  const written = await Promise.all([...combined.values()].map((sample) => saveSample(records, sample, signal)));
  for (const sample of written) samples.set(sample.recordId, sample.value);
  return reports.map((report) => ({
    ...report,
    limits: report.limits.map((limit) => ({
      ...limit,
      history: [...samples.values()]
        .filter(
          (sample) =>
            sample.providerId === report.id &&
            sample.limitId === limit.id &&
            sample.resetsAt === (limit.resetsAt ?? null),
        )
        .map(({ at, usedPercent }) => ({ at, usedPercent }))
        .sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
    })),
  }));
};

export const quotaSeries = (limit: QuotaLimit, checkedAt: string, displayedAt = Date.parse(checkedAt)) => {
  const now = Date.parse(checkedAt);
  const reset = limit.resetsAt ? Date.parse(limit.resetsAt) : NaN;
  const duration = (limit.windowMinutes ?? 0) * 60000;
  const periodStart = reset - duration;
  const knownPeriod = duration > 0 && Number.isFinite(reset) && periodStart <= now && reset > now;
  const observations = [
    ...(limit.history ?? []).filter((sample) => sample.at !== checkedAt),
    { at: checkedAt, usedPercent: 100 - limit.remainingPercent },
  ];
  const history = observations
    .filter((sample) => Date.parse(sample.at) <= now && (!knownPeriod || Date.parse(sample.at) >= periodStart))
    .map((sample) => ({ time: Date.parse(sample.at), used: sample.usedPercent }))
    .sort((a, b) => a.time - b.time);
  const start = knownPeriod ? periodStart : Math.min(history[0]?.time ?? now, now - hour);
  // Every series starts at zero visually; the anchor is never saved as an observation.
  if (history[0]?.time !== start || history[0]?.used !== 0) history.unshift({ time: start, used: 0 });
  const end = Number.isFinite(reset) && reset > now ? reset : now;
  const prediction = forecastLimit(limit, now, displayedAt);
  const used = 100 - limit.remainingPercent;
  const forecast = prediction
    ? [
        { time: now, used },
        { time: end, used: prediction.projectedPercent },
      ]
    : [];
  const crossing = prediction?.runsOutAt;
  return { history, forecast, start, end, crossing: crossing !== undefined && crossing > now ? crossing : undefined };
};
