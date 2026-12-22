import { Button } from "@chakra-ui/react";
import { AlertMessage } from "@pstdio/ui";
import { useState } from "react";

interface PlannerReadErrorProps {
  error?: Error;
  retry(): void;
  retryLabel?: string;
  dismissible?: boolean;
}

export const PlannerReadError = (props: PlannerReadErrorProps) => {
  const { error, retry, dismissible = true } = props;
  const [dismissed, setDismissed] = useState<Error>();
  if (!error || (dismissible && error === dismissed)) return null;
  return (
    <AlertMessage
      size="sm"
      status="error"
      title={error.message}
      dismissible={dismissible}
      position={dismissible ? "absolute" : "relative"}
      bottom="xs"
      insetInlineStart="xs"
      zIndex="docked"
      onClose={() => setDismissed(error)}
      endElement={<Button onClick={retry}>{props.retryLabel ?? "Retry"}</Button>}
    />
  );
};
