import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Button } from "@ui-sdk/react/button";
import { useState } from "react";
import { PerformancePopoverContent } from "./performance-popover-content";
import { smoothSnapshot } from "./performance-snapshot.fixtures";

const PerformanceActionFeedback = () => {
  const [confirmed, setConfirmed] = useState(false);
  const [requested, setRequested] = useState<boolean>();
  const [copying, setCopying] = useState(false);
  const [pendingExtensions, setPendingExtensions] = useState<ReadonlySet<string>>(new Set());

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-lg)" }}>
      <Button
        data-size="sm"
        onClick={() => {
          if (requested !== undefined) setConfirmed(requested);
          setRequested(undefined);
          setCopying(false);
          setPendingExtensions(new Set());
        }}
      >
        Finish pending actions
      </Button>
      <div
        style={{
          width: "23.75rem",
          borderWidth: "1px",
          borderStyle: "solid",
          borderColor: "var(--ui-border)",
          backgroundColor: "var(--ui-background)",
        }}
      >
        <PerformancePopoverContent
          snapshot={{ ...smoothSnapshot, pausedExtensionIds: ["installed-motion"] }}
          copying={copying}
          pendingExtensions={pendingExtensions}
          onCopy={() => setCopying(true)}
          onPause={(id) => setPendingExtensions(new Set([...pendingExtensions, id]))}
          onResume={(id) => setPendingExtensions(new Set([...pendingExtensions, id]))}
          onDismissActionError={() => {}}
          renderOverlay={{
            state: { supported: true, enabled: requested ?? confirmed, scope: "workbench" },
            pending: requested !== undefined,
            onEnabledChange: setRequested,
          }}
        />
      </div>
    </div>
  );
};
const meta = {
  title: "Extensions/Prompt Studio Performance Monitoring/Pending actions",
  component: PerformanceActionFeedback,
} satisfies CanvasMeta<typeof PerformanceActionFeedback>;
export default meta;

export const PerformanceActionsPending: CanvasFrame<typeof meta> = {
  id: "extensions-performance--actions-pending",
};
