import { deployedMachineId } from "./lab-navigation";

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
    resource?.extensionId === "pstdio.cloud-control" &&
    (resource.type === "deployed-machine" || resource.type === "machine")
  )
    return resource.id;
  return null;
}

const failureKinds = [
  "shallow_repository",
  "empty_source",
  "invalid_comparison_ref",
  "repository_folder_missing",
  "run_log_folder_missing",
  "controller_setup",
  "google_login_missing",
  "preview_helper_missing",
  "preview_helper_failed",
  "preview_duration_invalid",
  "preview_kind_invalid",
  "preview_workspace_missing",
  "preview_workspace_unavailable",
  "preview_url_invalid",
  "template_version_missing",
] as const;
type FailureKind = (typeof failureKinds)[number];

const runRowCommands = new Set(["runs.show", "runs.cancel"]);

export function commandFailureDetails(command: string, event: FailureEvent) {
  const { params } = event;
  const run = params.runId || (runRowCommands.has(command) ? params.rowId : undefined);
  const environment = params.environmentId || params.environment || params.workspaceId || params.machineId;
  const stopping = command === "environments.stop";
  const row = stopping ? params.rowId : undefined;
  const target = environment || row || workspaceResource(event.resource);
  const machine = typeof target === "string" && command.startsWith("deployed.") ? deployedMachineId(target) : target;
  return {
    ...diagnostics(event),
    runId: uuid(run),
    workspaceId: stopping && params.all ? null : uuid(machine),
  };
}
