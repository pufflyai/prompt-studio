import { Box, ChakraProvider } from "@chakra-ui/react";
import { psTheme } from "@pstdio/ui";
import { WorkspaceMonitoringOverview } from "./workspace-monitoring-dashboard";

export default { title: "Cloud Control/Workspace monitoring" };

const to = Date.UTC(2026, 11, 14, 8);
const from = to - 3_600_000;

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
