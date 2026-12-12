import { ActionErrorSlot, AlertMessage } from "@pstdio/ui";
import { type ReactNode, useState } from "react";

interface ActionError {
  title?: string;
  description?: string;
}

export const useActionError = (edge: "top" | "bottom" | "above" | "below" = "bottom", additionalNotice?: ReactNode) => {
  const [error, setError] = useState<ActionError>();
  const clearError = () => setError(undefined);
  const errorAlert = error ? (
    <AlertMessage compact status="error" role="alert" title={error.title} onClose={clearError}>
      {error.description}
    </AlertMessage>
  ) : null;
  return {
    showError: setError,
    clearError,
    errorNotice:
      errorAlert || additionalNotice ? (
        <ActionErrorSlot edge={edge}>
          {errorAlert}
          {additionalNotice}
        </ActionErrorSlot>
      ) : null,
  };
};
