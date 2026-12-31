import { Box, ChakraProvider, Flex } from "@chakra-ui/react";
import { psTheme } from "@pstdio/ui";
import { useState } from "react";
import { estimateGcpComputeCost } from "./gcp-compute-cost";
import { periodBounds } from "./monitoring-period";
import { MonitoringPeriodGuard, MonitoringPeriodPicker } from "./monitoring-period-picker";
import { checks, panelDefinitions, type Snapshot } from "./relay/model";
import { WorkspaceMonitoringOverview } from "./workspace-monitoring-dashboard";

export default { title: "Extensions/Cloud Control/Workspace monitoring" };

const to = Date.UTC(2026, 11, 14, 8);

const relay = (queriedAt: number, from: number, to: number): Snapshot => ({
  range: "1h",
  section: "Health",
  start: from / 1000,
  end: to / 1000,
  queriedAt,
  connection: "connected",
  health: [
    { check: "HTTP", start: from / 1000, end: to / 1000, state: "Healthy" },
    { check: "Sync", start: from / 1000, end: to / 1000, state: "Warning" },
  ],
  checks: checks.map(([id, label]) => ({ id, label, state: id === "sync" ? "warning" : "ok", observedAt: to / 1000 })),
  panels: panelDefinitions.map((panel, index) => ({
    ...panel,
    points:
      panel.kind === "capacity"
        ? [{ time: to / 1000, series: "Workspace account", value: 34 }]
        : [
            { time: from / 1000, series: "Observed", value: index + 2 },
            { time: to / 1000, series: "Observed", value: index + 4 },
          ],
  })),
});

const monthStart = Date.UTC(2026, 11, 1) / 1000;
const cost = estimateGcpComputeCost(
  [
    {
      metric: {
        label_topology_kubernetes_io_region: "us-central1",
        label_node_kubernetes_io_instance_type: "e2-standard-2",
      },
      values: Array.from({ length: 321 }, (_, index) => [
        monthStart + index * 3600,
        String(1 + (Math.floor(index / 20) % 4)),
      ]),
    },
    {
      metric: {
        label_topology_kubernetes_io_region: "us-central1",
        label_node_kubernetes_io_instance_type: "e2-custom-6-12288",
      },
      values: [[to / 1000, "2"]],
    },
  ],
  to / 1000,
);

export function Overview({
  healthUnavailable = false,
  idle = false,
}: {
  healthUnavailable?: boolean;
  idle?: boolean;
} = {}) {
  const [queriedAt] = useState(() => Date.now() / 1000);
  const [range, setRange] = useState("day");
  const { from, to } = periodBounds(range) ?? periodBounds("day")!;
  const snapshot = relay(queriedAt, from, to);
  if (idle) {
    for (const panel of snapshot.panels) {
      if (panel.id === "latency") panel.points = [];
      if (panel.id === "errors") panel.points = panel.points.map((point) => ({ ...point, value: 0 }));
    }
  }
  return (
    <ChakraProvider value={psTheme}>
      <Box w="full" h="3xl" minH="0" display="flex" flexDirection="column">
        <MonitoringPeriodGuard range={range} onChange={setRange} t={(_, label) => label}>
          <Flex justify="end" p="md" borderBottomWidth="1px">
            <MonitoringPeriodPicker range={range} onChange={setRange} t={(_, label) => label} />
          </Flex>
          <WorkspaceMonitoringOverview
            summary={{
              name: "Cloud deployment",
              running: 5,
              peak: 5,
              from,
              to,
              points: [
                { time: from, count: 2 },
                { time: to, count: 5 },
              ],
              runningByTemplate: [
                { template: "pst-test", count: 3 },
                { template: "very-long-artifact-based-runner-template-name", count: 2 },
              ],
              templateHistory: [
                {
                  template: "pst-test",
                  points: [
                    { time: from, count: 0 },
                    { time: (from + to) / 2, count: 1 },
                    { time: to, count: 3 },
                  ],
                },
                {
                  template: "very-long-artifact-based-runner-template-name",
                  points: [
                    { time: from, count: 0 },
                    { time: to, count: 2 },
                  ],
                },
                {
                  template: "finished-preview",
                  points: [
                    { time: from, count: 2 },
                    { time: to, count: 0 },
                  ],
                },
              ],
              monthlyCostUsd: 1080,
              usage: { runtimeMs: 7_200_000, costUsd: 1.5, unpricedRuntimeMs: 1_800_000 },
              buckets: [{ from, to, runtimeMs: 7_200_000, costUsd: 1.5, unpricedRuntimeMs: 1_800_000 }],
            }}
            counts={{ extensions: 38, accounts: 127 }}
            relay={healthUnavailable ? null : { ...snapshot, panels: [] }}
            relayCharts={{ ...snapshot, section: "Charts", health: [] }}
            cost={cost}
            nodes={{
              activeNodes: 3,
              nodeHistory: {
                start: from / 1000,
                end: to / 1000,
                points: [2, 2, 3, 5, null, null, 4, 3, 3].map((value, index) => ({
                  time: (from + ((to - from) * index) / 8) / 1000,
                  value,
                })),
              },
            }}
            locale="en"
            range={range}
            t={(_key, fallback, args) => fallback.replace(/{{(.*?)}}/g, (match, name) => String(args?.[name] ?? match))}
          />
        </MonitoringPeriodGuard>
      </Box>
    </ChakraProvider>
  );
}

export const HealthUnavailable = () => <Overview healthUnavailable />;

export const IdleRelay = () => <Overview idle />;
