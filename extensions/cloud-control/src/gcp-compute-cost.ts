import { e2Rates } from "./gcp-e2-prices";

const MONTHLY_HOURS = 730;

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

export function estimateGcpComputeCost(
  series: InstanceSeries[],
  { start, end, steps }: { start: number; end: number; steps: number },
) {
  const samples = new Map<number, InstanceSample>();
  const step = (end - start) / steps;
  for (const { metric, values } of series) {
    const rate = gcpInstanceHourlyUsd(metric);
    for (const [time, value] of values ?? []) {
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
  const points = Array.from({ length: steps + 1 }, (_, index) => {
    const time = start + index * step;
    return { time, hourlyUsd: observedHourlyCost(samples.get(time)) };
  });
  const current = samples.get(end);
  const hourlyUsd = observedHourlyCost(current);
  return {
    monthlyUsd: hourlyUsd === null ? null : hourlyUsd * MONTHLY_HOURS,
    unpricedInstances: current?.unpriced ?? 0,
    instances: current && !current.invalid ? current.instances : null,
    history: { start, end, points },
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
