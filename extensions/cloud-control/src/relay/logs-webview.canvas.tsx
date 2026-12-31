import { ChakraProvider, Stack } from "@chakra-ui/react";
import { psTheme } from "@pstdio/ui";
import { useRef } from "react";
import { LogEntries } from "./log-entries";
import type { FailureRow } from "./model";

export default { title: "Extensions/Cloud Control/Logs" };

const deployment = { id: "demo", managerOrigin: "https://manager.example" };
const timestamp = BigInt(Date.UTC(2026, 11, 14, 8)) * 1_000_000n;
const rows: FailureRow[] = Array.from({ length: 40 }, (_, index) => ({
  timestamp: String(timestamp - BigInt(index) * 1_000_000_000n),
  service: index % 2 === 0 ? "relay" : "manager",
  code: "request_failed",
  cause: `Synthetic request failure ${index + 1}`,
}));

export function ServiceLogs() {
  const olderAttempts = useRef(0);
  return (
    <ChakraProvider value={psTheme}>
      <Stack h="3xl" minH="0">
        <LogEntries
          locale="en"
          t={(_key, fallback) => fallback}
          readPage={async (_signal, before) => {
            if (before && ++olderAttempts.current === 1) return { status: "unavailable" };
            const older: FailureRow = {
              timestamp: String(timestamp - 60_000_000_000n),
              service: "manager",
              code: "connection_failed",
              cause: "Older synthetic service failure",
            };
            return {
              status: "ok",
              page: {
                deployment,
                rows: before ? [older] : rows,
                next: before ? null : "older",
                boundaryLimited: false,
                truncated: !before,
              },
            };
          }}
        />
      </Stack>
    </ChakraProvider>
  );
}
