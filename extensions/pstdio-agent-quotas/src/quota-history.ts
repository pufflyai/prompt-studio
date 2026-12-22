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

const readSamples = async (records: Records, cutoff: number, signal?: AbortSignal) => {
  const saved = new Map<string, SavedSample>();
  let after: string | undefined;
  do {
    signal?.throwIfAborted();
    const page = await records.query({ kind: "quota", limit: 100, after });
    const expired = [];
    for (const row of page.rows) {
      const sample = row.value as unknown as SavedSample;
      if (sample.kind !== "quota-sample") continue;
      if (Date.parse(sample.at) < cutoff) expired.push({ kind: "quota", id: row.id, delete: true as const });
      else saved.set(row.id, sample);
    }
    // A racing refresh can refuse cleanup. The next overview will retry expired hours.
    if (expired.length)
      await records.commit({ operationId: records.ids.create(), conditional: true, observed: page.at, edits: expired });
    after = page.next ?? undefined;
  } while (after);
  return saved;
};

// Each hourly observation is an independent record; concurrent checks never replace a whole history.
export const saveQuotaHistory = async (
  ctx: Pick<CommandContext, "storage" | "projectId">,
  reports: ProviderQuotas[],
  now = Date.now(),
  signal?: AbortSignal,
  legacy: SavedSample[] = [],
) => {
  const records = ctx.storage.records;
  const samples = await readSamples(records, now - retention, signal);
  const sampleId = (providerId: string, limitId: string, resetsAt: string | null, at: string) =>
    projectRecordId(
      ctx.projectId,
      `quota:${providerId}:${limitId}:${resetsAt ?? "unknown"}:${Math.floor(Date.parse(at) / hour)}`,
    );
  const current = reports.flatMap((report) =>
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
  const previous = legacy.flatMap((value) =>
    Date.parse(value.at) >= now - retention
      ? [{ recordId: sampleId(value.providerId, value.limitId, value.resetsAt, value.at), value }]
      : [],
  );
  const combined = new Map<string, SampleRecord>();
  for (const sample of [...previous, ...current]) {
    const old = combined.get(sample.recordId);
    if (!old || Date.parse(sample.value.at) > Date.parse(old.value.at)) combined.set(sample.recordId, sample);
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
