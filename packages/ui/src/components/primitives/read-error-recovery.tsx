import { Button } from "@ui-sdk/react/button";
import { useState } from "react";
import { ActionErrorSlot } from "./action-error-slot";
import { AlertMessage } from "./alert";

interface ReadErrorRecoveryProps {
  title: string;
  error?: string;
  retry: () => void;
  retryLabel?: string;
}

/** A failed initial read has no content to anchor feedback to, so it owns its recovery space. */
export const ReadErrorRecovery = ({ title, error, retry, retryLabel = "Retry" }: ReadErrorRecoveryProps) => {
  const [attempt, setAttempt] = useState(0);
  return (
    <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xs)", alignItems: "start", width: "100%" }}>
      <Button
        data-size="xs"
        data-variant="outline"
        onClick={() => {
          setAttempt((value) => value + 1);
          retry();
        }}
      >
        {retryLabel}
      </Button>
      <div style={{ position: "relative", width: "100%", minHeight: "5rem" }}>
        <ActionErrorSlot edge="top">
          <AlertMessage key={attempt} compact status="error" style={{ maxHeight: "4rem" }} title={title}>
            {error}
          </AlertMessage>
        </ActionErrorSlot>
      </div>
    </div>
  );
};
