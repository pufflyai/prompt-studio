import { Box, Button } from "@chakra-ui/react";
import type { CanvasMeta } from "@pstdio/canvas";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { useState } from "react";
import { MeterReadout } from "./meter-readout";
import type { ProviderQuotas } from "./shared";

const readings = [
  { id: "claude", label: "Claude Code", short: "Claude", icon: "sparkles", session: 72, week: 84 },
  { id: "opencode", label: "OpenCode", short: "OpenCode", icon: "terminal", session: 4, week: 43 },
].map(({ session, week, ...reading }) => ({
  ...reading,
  status: "available",
  checkedAt: "2026-11-30T12:00:00.000Z",
  limits: [
    { id: "five_hour", label: "5-hour window", remainingPercent: session },
    { id: "seven_day", label: "Weekly", remainingPercent: week },
  ],
})) satisfies ProviderQuotas[];

export const SwitchHarness = () => {
  const [provider, setProvider] = useState(readings[0]);
  return (
    <ChakraProvider value={psTheme}>
      <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xl)", alignItems: "start" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md, 0.5rem)" }}>
          {readings.map((reading) => (
            <Button
              key={reading.id}
              size="xs"
              variant="outline"
              aria-pressed={provider === reading}
              onClick={() => setProvider(reading)}
            >
              {reading.label}
            </Button>
          ))}
        </div>
        <Box h="6" css={{ "& > button": { height: "full" } }}>
          <MeterReadout provider={provider} />
        </Box>
      </div>
    </ChakraProvider>
  );
};

export default { title: "Extensions/Agent Quotas/Status bar", component: SwitchHarness } satisfies CanvasMeta;
