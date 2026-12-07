import "@ui-sdk/core/web.css";
import "./quota.css";
import type { CanvasMeta } from "@pstdio/canvas";
import { Button } from "@ui-sdk/react/button";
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
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xl)", alignItems: "start" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md, 0.5rem)" }}>
        {readings.map((reading) => (
          <Button
            key={reading.id}
            data-size="xs"
            data-variant="outline"
            aria-pressed={provider === reading}
            onClick={() => setProvider(reading)}
          >
            {reading.label}
          </Button>
        ))}
      </div>
      <div className="quota-meter-preview">
        <MeterReadout provider={provider} />
      </div>
    </div>
  );
};

export default { title: "Extensions/Agent Quotas/Status bar", component: SwitchHarness } satisfies CanvasMeta;
