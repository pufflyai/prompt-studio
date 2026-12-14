import { Box, ChakraProvider } from "@chakra-ui/react";
import { psTheme } from "@pstdio/ui";
import { checks, type Snapshot } from "./relay/model";
import { WorkspaceMonitoringOverview } from "./workspace-monitoring-dashboard";

export default { title: "Cloud Control/Workspace monitoring" };

const to = Date.UTC(2026, 11, 14, 8);
const from = to - 3_600_000;

const relay = (): Snapshot => ({
  range: "1h",
  section: "Overview",
  start: from / 1000,
  end: to / 1000,
  queriedAt: Date.now() / 1000,
  connection: "connected",
  health: [
    { check: "HTTP", start: from / 1000, end: to / 1000, state: "Healthy" },
    { check: "Sync", start: from / 1000, end: to / 1000, state: "Warning" },
  ],
  checks: checks.map(([id, label]) => ({ id, label, state: id === "sync" ? "warning" : "ok", observedAt: to / 1000 })),
  panels: [
    {
      id: "latency",
      title: "Request latency",
      kind: "line",
      unit: "ms",
      points: [
        { time: from / 1000, series: "p95", value: 180 },
        { time: to / 1000, series: "p95", value: 230 },
      ],
    },
    {
      id: "errors",
      title: "Request failures",
      kind: "bar",
      unit: "requests / bin",
      points: [
        { time: from / 1000, series: "503", value: 0 },
        { time: to / 1000, series: "503", value: 2 },
      ],
    },
  ],
});

export function Overview() {
  return (
    <ChakraProvider value={psTheme}>
      <Box h="3xl" minH="0" display="flex" flexDirection="column">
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
              { template: "test-runner", count: 3 },
              { template: "web-preview", count: 2 },
            ],
            monthlyCostUsd: 1080,
            usage: { runtimeMs: 7_200_000, costUsd: 1.5, unpricedRuntimeMs: 1_800_000 },
            buckets: [{ from, to, runtimeMs: 7_200_000, costUsd: 1.5, unpricedRuntimeMs: 1_800_000 }],
          }}
          counts={{ extensions: 38, accounts: 127 }}
          relay={relay()}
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
          range="hour"
          t={(_key, fallback, args) => fallback.replace(/{{(.*?)}}/g, (match, name) => String(args?.[name] ?? match))}
        />
      </Box>
    </ChakraProvider>
  );
}
