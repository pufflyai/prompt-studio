import { Box } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { useState } from "react";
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
        resetsAt: "2026-11-13T00:00:00Z",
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
        remainingPercent: 26,
        windowMinutes: 300,
        resetsAt: "2026-11-10T14:00:00Z",
      },
      {
        id: "weekly",
        label: "Weekly",
        remainingPercent: 65,
        windowMinutes: 10080,
        resetsAt: "2026-11-14T00:00:00Z",
      },
    ],
  },
  {
    id: "harness-copilot",
    label: "GitHub Copilot",
    short: "Copilot",
    icon: "bot",
    status: "available",
    checkedAt,
    limits: [
      {
        id: "premium",
        label: "Premium requests",
        remainingPercent: 58,
        windowMinutes: 43200,
        resetsAt: "2026-11-25T00:00:00Z",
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
    message: "Check the installation and sign-in.",
  },
];

interface PreviewProps {
  dashboard?: boolean;
  state: "readings" | "stale" | "unavailable" | "empty" | "loading";
}

const Preview = (props: PreviewProps) => {
  const { state } = props;
  const unavailable = providers.map((provider) => ({ ...provider, status: "unavailable" as const, limits: [] }));
  const stale = providers.map((provider) => ({
    ...provider,
    status: "unavailable" as const,
    lastSuccessfulAt: provider.limits.length ? new Date(now - 180_000).toISOString() : undefined,
  }));
  const [dashboard, setDashboard] = useState(props.dashboard ?? false);
  return (
    <ChakraProvider value={psTheme}>
      <Box w={dashboard ? "4xl" : "performance-popover"} maxW="full" bg="bg" borderWidth="1px" borderRadius="xs">
        <QuotaSurface
          dashboard={dashboard}
          onDashboardChange={setDashboard}
          now={now}
          current={state === "readings" ? providers[1] : undefined}
          providers={{ loading: undefined, empty: [], unavailable, stale, readings: providers }[state]}
          onDismissError={() => {}}
        />
      </Box>
    </ChakraProvider>
  );
};

export default { title: "Extensions/Agent quotas", component: Preview } satisfies CanvasMeta<typeof Preview>;

export const Overview: CanvasFrame<PreviewProps> = {
  name: "All harnesses expanded",
  description:
    "Harness names are static. All limits stay visible. The graph icon appears only when a harness has readings.",
  args: { state: "readings" },
  controls: {
    state: {
      type: "select",
      options: ["readings", "stale", "unavailable", "empty", "loading"].map((value) => ({ value, label: value })),
    },
  },
};

export const Dashboard: CanvasFrame<PreviewProps> = {
  name: "Quota dashboard",
  description:
    "One row per harness. The orange forecast starts at the current balance. A ring marks where it crosses the dashed limit.",
  args: { state: "readings", dashboard: true },
};

export const Unavailable: CanvasFrame<PreviewProps> = {
  name: "No quota readings",
  description:
    "Every harness keeps its name and empty label. Sign-in guidance stays visible. There is no dashboard control.",
  args: { state: "unavailable" },
};
