import { Box, Button, HStack, Stack } from "@chakra-ui/react";
import type { CanvasMeta } from "@pstdio/canvas";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { useState } from "react";
import { MeterReadout } from "./meter-readout";
import type { ProviderQuotas } from "./shared";

const readings = [
  { id: "claude", label: "Claude Code", short: "Claude", icon: "sparkles", session: 72, week: 84 },
  { id: "opencode", label: "OpenCode", short: "OpenCode", icon: "terminal", week: 43 },
].map(({ session, week, ...reading }) => ({
  ...reading,
  status: "available",
  checkedAt: "2026-11-30T12:00:00.000Z",
  limits: [
    ...(session === undefined ? [] : [{ id: "five_hour", label: "5-hour window", remainingPercent: session }]),
    { id: "seven_day", label: "Weekly", remainingPercent: week },
  ],
})) satisfies ProviderQuotas[];

export const SwitchHarness = () => {
  const [provider, setProvider] = useState(readings[0]);
  const [stale, setStale] = useState(false);
  return (
    <ChakraProvider value={psTheme}>
      <Stack gap="md" align="start">
        <HStack>
          <Button size="xs" variant="outline" aria-pressed={stale} onClick={() => setStale(!stale)}>
            Failed refresh
          </Button>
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
        </HStack>
        <Box h="6" css={{ "& > button": { height: "full" } }}>
          <MeterReadout
            provider={
              stale && provider
                ? { ...provider, status: "unavailable", lastSuccessfulAt: provider.checkedAt }
                : provider
            }
          />
        </Box>
      </Stack>
    </ChakraProvider>
  );
};

export default { title: "Extensions/Agent quotas/Status bar", component: SwitchHarness } satisfies CanvasMeta;
