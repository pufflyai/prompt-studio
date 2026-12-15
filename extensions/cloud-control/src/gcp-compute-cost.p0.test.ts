import { expect, test } from "bun:test";
import { estimateGcpComputeCost } from "./gcp-compute-cost";

test("accumulates compute across changes in node count and predicts the end of the UTC month", () => {
  const start = Date.UTC(2028, 1, 1) / 1000;
  const end = start + 7200;
  const rate = 0.06701142;
  const cost = estimateGcpComputeCost(
    [
      {
        metric: {
          label_topology_kubernetes_io_region: "us-central1",
          label_node_kubernetes_io_instance_type: "e2-standard-2",
        },
        values: [
          [start, "1"],
          [start + 3600, "3"],
          [end, "3"],
        ],
      },
    ],
    end,
  );
  expect(cost.history.points.map((p) => p.costUsd)).toEqual([0, rate, 4 * rate]);
  expect(cost.monthlyUsd).toBeCloseTo(2 * rate * 29 * 24);
  expect(cost.history.forecast[0]).toEqual(cost.history.points.at(-1)!);
  expect(cost.history.forecast.at(-1)?.time).toBe(Date.UTC(2028, 2, 1) / 1000);
});
