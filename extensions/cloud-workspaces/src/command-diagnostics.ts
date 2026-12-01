// Only these operator-facing categories and canonical IDs may reach the shared log.
// Controller replies, helper stderr, commands and signed URLs may contain credentials.
const uuid = (value: unknown) =>
  typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value) ? value : null;

interface FailureEvent {
  params: Record<string, unknown>;
  resource?: { type: string; id: string; extensionId?: string };
  error?: unknown;
  data?: unknown;
}

export const diagnosticError = (kind: FailureKind, message: string) =>
  Object.assign(new Error(message), { failureKind: kind });

function diagnostics(event: FailureEvent) {
  const details = event.error ?? event.data;
  if (!details || typeof details !== "object") return { cause: null, httpStatus: null };
  const status = "status" in details ? details.status : undefined;
  const httpStatus =
    typeof status === "number" && Number.isInteger(status) && status >= 100 && status <= 599 ? status : null;
  const kind = "failureKind" in details ? details.failureKind : undefined;
  const cause =
    failureKinds.find((candidate) => candidate === kind) ?? (httpStatus === null ? null : "controller_http");
  return { cause, httpStatus };
}

function workspaceResource(resource: FailureEvent["resource"]) {
  if (resource?.type === "workspace" && resource.extensionId === "pstdio") return resource.id;
  if (
    resource?.extensionId === "pocketcoder.pocketcoder" &&
    (resource.type === "deployed-machine" || resource.type === "machine")
  )
    return resource.id;
  return null;
}

const failureKinds = [
  "preview_workspace_missing",
  "preview_workspace_unavailable",
  "preview_helper_missing",
  "preview_helper_failed",
  "preview_url_invalid",
  "template_version_missing",
] as const;
type FailureKind = (typeof failureKinds)[number];

export function commandFailureDetails(event: FailureEvent) {
  const { params } = event;
  return {
    ...diagnostics(event),
    runId: uuid(params.runId),
    workspaceId: uuid(
      params.machineId ??
        params.workspaceId ??
        params.environmentId ??
        params.environment ??
        workspaceResource(event.resource),
    ),
  };
}
