import { workbenchText } from "../shared/localization";

// Keep cancellation machine-readable even across the extension bridge.
export const closedTextView = () =>
  Object.assign(new Error(workbenchText("connectDocumentFailed")), { code: "session_closed", retryable: false });
