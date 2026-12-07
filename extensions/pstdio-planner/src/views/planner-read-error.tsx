import { AlertMessage } from "@pstdio/ui";
import { Button } from "@ui-sdk/react/button";
import { useState } from "react";

interface PlannerReadErrorProps {
  error?: Error;
  retry(): void;
}

export const PlannerReadError = (props: PlannerReadErrorProps) => {
  const { error, retry } = props;
  const [dismissed, setDismissed] = useState<Error>();
  if (!error || error === dismissed) return null;
  return (
    <AlertMessage
      size="sm"
      status="error"
      title={error.message}
      style={{
        position: "absolute",
        insetBlockEnd: "var(--pstdio-space-xs)",
        insetInlineStart: "var(--pstdio-space-xs)",
        zIndex: 10,
      }}
      onClose={() => setDismissed(error)}
      endElement={<Button onClick={retry}>Retry</Button>}
    />
  );
};
