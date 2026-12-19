import type { ExtensionDiagnostic, ExtensionsCheckResponse } from "pstdio-api-contracts";

export type UnknownRecord = Record<string, unknown>;

export const isRecord = (value: unknown): value is UnknownRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const addDiagnostic = (check: ExtensionsCheckResponse, diagnostic: ExtensionDiagnostic) => {
  check.diagnostics.push(diagnostic);
  if (diagnostic.severity === "error") check.errorCount += 1;
  if (diagnostic.severity === "warning") check.warningCount += 1;
};

// A bad contract invalidates only that discovery entry. Keep it as an authoring
// error in checks without rejecting the rest of the source during activation.
export const blocksActivation = ({ severity, code }: Pick<ExtensionDiagnostic, "severity" | "code">) =>
  severity === "error" && code !== "command_contract_params_mismatch";
export const hasBlockingErrors = (check: ExtensionsCheckResponse) =>
  check.errorCount >
  check.diagnostics.filter((diagnostic) => diagnostic.severity === "error" && !blocksActivation(diagnostic)).length;
