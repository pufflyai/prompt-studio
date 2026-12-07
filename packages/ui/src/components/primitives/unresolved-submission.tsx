import { Button } from "@ui-sdk/react/button";
import { useState } from "react";
import { AlertMessage } from "./alert";

interface SubmissionRecovery {
  copyDraft(): Promise<void>;
  dismiss(): void;
  discard(): void;
  isRetained(): boolean;
}

export class UnresolvedSubmissionError extends Error {
  readonly recovery: SubmissionRecovery;

  constructor(recovery: SubmissionRecovery, cause?: unknown, message = "Creation could not be confirmed.") {
    super(message, { cause });
    this.name = "UnresolvedSubmissionError";
    this.recovery = recovery;
  }
}

interface UnresolvedSubmissionProps {
  submission: UnresolvedSubmissionError;
  onClose(): void;
  onInspect?(): void;
  onDiscard(): void;
}

export const UnresolvedSubmission = (props: UnresolvedSubmissionProps) => {
  const { submission, onClose, onInspect, onDiscard } = props;
  const [copyError, setCopyError] = useState(false);
  const dismiss = () => {
    submission.recovery.dismiss();
    onClose();
  };
  return (
    <AlertMessage status="warning" title={submission.message} compact>
      <p>The draft is available. Inspect your resources before starting another submission.</p>
      <div className="pstdio-row" style={{ gap: "var(--pstdio-space-md)", flexWrap: "wrap" }}>
        <Button data-size="xs" onClick={onInspect ?? onClose}>
          Inspect resources
        </Button>
        <Button data-size="xs" onClick={() => void submission.recovery.copyDraft().catch(() => setCopyError(true))}>
          Copy draft
        </Button>
        <Button data-size="xs" onClick={dismiss}>
          Dismiss
        </Button>
        <Button
          data-size="xs"
          data-variant="destructive"
          onClick={() => {
            submission.recovery.discard();
            onDiscard();
          }}
        >
          Discard draft
        </Button>
      </div>
      {copyError ? (
        <AlertMessage compact status="error" title="Could not copy the draft." onClose={() => setCopyError(false)} />
      ) : null}
    </AlertMessage>
  );
};
