import { e2Rates } from "./gcp-e2-prices";

const predefined = /^e2-(standard|highmem|highcpu)-(2|4|8|16|32)$/;
const custom = /^e2-custom-(\d{1,2})-(\d{3,6})$/;

export function gcpInstanceHourlyUsd(labels: Record<string, string>) {
  const { label_topology_kubernetes_io_region: region, label_node_kubernetes_io_instance_type: machine } = labels;
  const provisioning = labels.label_cloud_google_com_gke_provisioning;
  if (
    !region ||
    !Object.hasOwn(e2Rates, region) ||
    labels.label_cloud_google_com_gke_spot === "true" ||
    labels.label_cloud_google_com_gke_preemptible === "true" ||
    (provisioning && provisioning !== "standard")
  ) {
    return null;
  }
  const [standard, highmem, highcpu, customCpu, customGiB] = e2Rates[region]!;
  // The published shared-core rates scale with the e2-standard-2 rate.
  if (machine === "e2-micro") return standard / 8;
  if (machine === "e2-small") return standard / 4;
  if (machine === "e2-medium") return standard / 2;
  const fixed = predefined.exec(machine ?? "");
  if (fixed) {
    const flavor = fixed[1] as "standard" | "highmem" | "highcpu";
    const cores = Number(fixed[2]);
    if (flavor === "highmem" && cores > 16) return null;
    return { standard, highmem, highcpu }[flavor] * (cores / 2);
  }
  const shape = custom.exec(machine ?? "");
  if (!shape) return null;
  const cores = Number(shape[1]);
  const memoryGiB = Number(shape[2]) / 1024;
  if (cores < 2 || cores > 32 || cores % 2 !== 0 || memoryGiB < cores * 0.5 || memoryGiB > cores * 8) return null;
  return cores * customCpu + memoryGiB * customGiB;
}

interface InstanceSeries {
  metric: Record<string, string>;
  values?: [number, string][];
  value?: [number, string];
}

interface InstanceSample {
  hourlyUsd: number;
  unpriced: number;
  instances: number;
  invalid: boolean;
}

function observedHourlyCost(sample?: InstanceSample) {
  return sample?.unpriced === 0 && !sample.invalid ? sample.hourlyUsd : null;
}

function priceSamples(series: InstanceSeries[]) {
  const samples = new Map<number, InstanceSample>();
  for (const { metric, values, value: instant } of series) {
    const rate = gcpInstanceHourlyUsd(metric);
    for (const [time, value] of values ?? (instant ? [instant] : [])) {
      const count = Number(value);
      const sample = samples.get(time) ?? { hourlyUsd: 0, unpriced: 0, instances: 0, invalid: false };
      samples.set(time, sample);
      if (!Number.isSafeInteger(count) || count <= 0) {
        sample.invalid = true;
        continue;
      }
      if (rate === null) sample.unpriced += count;
      else sample.hourlyUsd += count * rate;
      sample.instances += count;
    }
  }
  return samples;
}

export function estimateGcpComputeCost(series: InstanceSeries[], end: number) {
  const samples = priceSamples(series);
  const current = samples.get(end);
  const month = new Date(end * 1000);
  const monthStart = Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), 1) / 1000;
  const monthEnd = Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1) / 1000;
  // Price each UTC hour with its opening inventory, including the elapsed
  // fraction of the current hour. Fill gaps at the observed time-weighted mean.
  const intervals = [];
  let observedSeconds = 0;
  let observedCost = 0;
  for (let time = monthStart; time < end; time += 3600) {
    const seconds = Math.min(3600, end - time);
    const hourlyUsd = observedHourlyCost(samples.get(time));
    intervals.push({ time: time + seconds, seconds, hourlyUsd });
    if (hourlyUsd === null) continue;
    observedSeconds += seconds;
    observedCost += (hourlyUsd * seconds) / 3600;
  }
  const latest = observedHourlyCost(current);
  const average = observedSeconds ? observedCost / observedSeconds : (latest ?? 0) / 3600;
  const partial = observedSeconds < end - monthStart;
  const points = [{ time: monthStart, costUsd: 0 }];
  let costUsd = 0;
  for (const { time, seconds, hourlyUsd } of intervals) {
    costUsd += seconds * (hourlyUsd === null ? average : hourlyUsd / 3600);
    points.push({ time, costUsd });
  }
  const monthlyUsd = latest === null ? null : costUsd + (monthEnd - end) * average;
  const forecast = monthlyUsd === null ? [] : [points.at(-1)!, { time: monthEnd, costUsd: monthlyUsd }];
  return {
    monthlyUsd,
    unpricedInstances: current?.unpriced ?? 0,
    instances: current && !current.invalid ? current.instances : null,
    history: { start: monthStart, end: monthEnd, points, forecast, partial },
    reason: current ? undefined : ("empty-inventory" as const),
  };
}

export const gcpComputeCostUnavailable = {
  monthlyUsd: null,
  unpricedInstances: 0,
  instances: null,
  history: undefined,
  reason: "inventory-unavailable" as const,
};
