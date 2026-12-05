/** @jsxImportSource @emotion/react */

import { Button, StatusWidget, statusItem } from "@pstdio/ui-core/components";
import { CheckCircle2, Gauge, GitBranch, Wifi, WifiOff } from "lucide-react";
import { useState } from "react";
import { row, Sample } from "./layout";

const frameRates = [60, 58, 57, 52, 45, 37, 28, 41, 54, 60, 59, 57, 48, 56, 60, 53];

const frameRateColor = (fps: number) => {
  if (fps < 30) return "var(--pstdio-fg-error)";
  if (fps < 50) return "var(--pstdio-fg-warning)";
  return "var(--ui-muted-foreground)";
};

export const PerformanceWidgetExample = () => {
  const [offset, setOffset] = useState(0);
  const recent = Array.from({ length: 12 }, (_, index) => frameRates[(index + offset) % frameRates.length]);
  const current = recent[recent.length - 1];
  return (
    <Sample title="Performance status widget">
      <StatusWidget
        label="Frame rate"
        value={`${current} fps`}
        icon={Gauge}
        tone="info"
        description={`Sample history. Lowest ${Math.min(...recent)} fps, highest ${Math.max(...recent)} fps.`}
        graph={
          <span
            aria-hidden="true"
            css={{
              display: "inline-flex",
              alignItems: "end",
              gap: "var(--pstdio-border-width)",
              blockSize: "var(--pstdio-icon-small)",
            }}
          >
            {recent.map((fps, index) => (
              <span
                key={(index + offset) % frameRates.length}
                css={{
                  inlineSize: "var(--pstdio-indicator-size)",
                  blockSize: `${(fps / 60) * 100}%`,
                  backgroundColor: frameRateColor(fps),
                }}
              />
            ))}
          </span>
        }
      >
        <Button onClick={() => setOffset((previous) => (previous + 1) % frameRates.length)}>Next sample</Button>
      </StatusWidget>
    </Sample>
  );
};

export const StatusWidgetExample = () => {
  const [connected, setConnected] = useState(true);
  return (
    <Sample title="Status widget">
      <section
        aria-label="Status bar preview"
        css={[
          row,
          {
            justifyContent: "space-between",
            gap: "var(--pstdio-space-xs)",
            border: "var(--pstdio-border-width) solid var(--ui-border)",
            borderRadius: "var(--ui-radius)",
          },
        ]}
      >
        <span css={statusItem}>
          <GitBranch aria-hidden="true" /> main
        </span>
        <div css={[row, { gap: "var(--pstdio-space-xs)" }]}>
          <StatusWidget
            label="Connection"
            value={connected ? "Connected" : "Offline"}
            icon={connected ? Wifi : WifiOff}
            tone={connected ? "success" : "warning"}
            description={connected ? "The preview connection is available." : "The preview is disconnected."}
          >
            <Button onClick={() => setConnected(!connected)}>
              {connected ? "Disconnect preview" : "Reconnect preview"}
            </Button>
          </StatusWidget>
          <StatusWidget
            label="Validation"
            value="4 passed"
            icon={CheckCircle2}
            tone="success"
            description="Build, types, Canvas, and browser validation passed."
          />
        </div>
      </section>
    </Sample>
  );
};
