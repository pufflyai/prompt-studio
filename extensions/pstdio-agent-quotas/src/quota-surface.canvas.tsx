import { Box } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { QuotaSurface } from "./quota-surface";
import type { ProviderQuotas } from "./shared";

const now = Date.parse("2026-11-10T12:00:00Z");
const checkedAt = new Date(now).toISOString();
const providers: ProviderQuotas[] = [
  {
    id: "harness-codex",
    label: "Codex",
    short: "Codex",
    icon: "terminal",
    status: "available",
    checkedAt,
    limits: [
      {
        id: "short",
        label: "5-hour window",
        remainingPercent: 72,
        windowMinutes: 300,
        resetsAt: "2026-11-10T14:00:00Z",
      },
      {
        id: "weekly",
        label: "Weekly",
        remainingPercent: 72,
        windowMinutes: 10080,
        resetsAt: "2026-11-16T00:00:00Z",
        history: [
          { at: "2026-11-09T18:00:00Z", usedPercent: 7 },
          { at: "2026-11-10T06:00:00Z", usedPercent: 24 },
        ],
      },
    ],
  },
  {
    id: "harness-claude-code",
    label: "Claude Code",
    short: "Claude",
    icon: "sparkles",
    status: "available",
    checkedAt,
    limits: [
      {
        id: "short",
        label: "5-hour window",
        remainingPercent: 34,
        windowMinutes: 300,
        resetsAt: "2026-11-10T14:00:00Z",
      },
    ],
  },
  {
    id: "harness-open-code",
    label: "OpenCode",
    short: "OpenCode",
    icon: "square-terminal",
    status: "unavailable",
    checkedAt,
    limits: [],
    message: "No account quota is available.",
  },
];

interface PreviewProps {
  state: "readings" | "empty" | "loading";
  dashboard?: boolean;
}

const Preview = ({ state, dashboard }: PreviewProps) => (
  <ChakraProvider value={psTheme}>
    <Box w={dashboard ? "4xl" : "performance-popover"} bg="bg" borderWidth="1px" borderRadius="xs">
      <QuotaSurface
        dashboard={dashboard}
        now={now}
        providers={{ loading: undefined, empty: [], readings: providers }[state]}
        onRefresh={() => {}}
        onDismissError={() => {}}
      />
    </Box>
  </ChakraProvider>
);

export default { title: "Extensions/Agent quotas", component: Preview } satisfies CanvasMeta<typeof Preview>;

export const Overview: CanvasFrame<PreviewProps> = {
  name: "Popover overview and detailed view",
  description: "Open Detailed view to expand the harness list with history and prediction plots.",
  args: { state: "readings" },
  controls: {
    state: { type: "select", options: ["readings", "empty", "loading"].map((value) => ({ value, label: value })) },
  },
};

export const Dashboard: CanvasFrame<PreviewProps> = {
  name: "Quota dashboard",
  args: { state: "readings", dashboard: true },
};
