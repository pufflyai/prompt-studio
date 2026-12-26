import { createHash } from "node:crypto";
import type { AutomationRunError } from "pst-api-contracts";
import { apiLogger } from "../../lib/logger";
import { legacyActivityEvents } from "../activity/activity-events";
import type { ExtensionsRouteDeps } from "../extensions/deps";
import { fireExtensionEventAsync } from "../extensions/extension-event-runtime";
import { AutomationRequestError } from "./automation-error";
import type { AutomationStorage } from "./automation-run-store";

export const MAX_IDEMPOTENCY_KEY_LENGTH = 200;
export const MAX_INPUT_BYTES = 64 * 1024;
const MAX_RESULT_BYTES = 64 * 1024;
const MAX_ERROR_BYTES = 8 * 1024;
export const DEFAULT_RUNS_PER_MINUTE = 60;
export { RUN_RETENTION_MS } from "pst-api-contracts";
export const DEFAULT_SHUTDOWN_GRACE_MS = 5_000;
export const automationTextEncoder = new TextEncoder();

export type AutomationPolicyDeps = {
  automationDBService: AutomationStorage;
  experimental?: boolean;
  getCommandDeps: () => ExtensionsRouteDeps;
};

export { AutomationRequestError };

export const canonicalJson = (value: unknown): string => {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.entries(value as Record<string, unknown>)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`)
    .join(",")}}`;
};

export const inputHash = (value: unknown) => createHash("sha256").update(canonicalJson(value)).digest("base64url");
const idempotencyFingerprint = (value: string) => createHash("sha256").update(value).digest("base64url").slice(0, 16);

export const toRunRecord = (
  run: NonNullable<Awaited<ReturnType<AutomationPolicyDeps["automationDBService"]["getRun"]>>>,
) => ({
  id: run.id,
  projectId: run.project_id,
  commandId: run.command_id,
  status: run.status,
  createdAt: run.created_at,
  ...(typeof run.input_json?.notBefore === "string" ? { notBefore: run.input_json.notBefore } : {}),
  startedAt: run.started_at,
  finishedAt: run.finished_at,
  result: run.result_json ?? null,
  error: run.error_json ?? null,
});

export const boundedResult = (value: unknown) => {
  const serialized = JSON.stringify(value ?? null);
  if (automationTextEncoder.encode(serialized).byteLength > MAX_RESULT_BYTES) {
    throw new Error("Command result exceeds the automation result limit.");
  }
  return JSON.parse(serialized) as unknown;
};

export const boundedError = (error: AutomationRunError): AutomationRunError => {
  if (automationTextEncoder.encode(JSON.stringify(error)).byteLength <= MAX_ERROR_BYTES) return error;
  return {
    code: "command_error_too_large",
    message: "Command error exceeded the automation error limit.",
    retryable: false,
  };
};

type AutomationRunRow = NonNullable<Awaited<ReturnType<AutomationPolicyDeps["automationDBService"]["getRunById"]>>>;

export const recordRunActivity = async (deps: AutomationPolicyDeps, run: AutomationRunRow) => {
  if (deps.experimental)
    apiLogger.info(
      {
        event: `automation.${run.status}`,
        project_id: run.project_id,
        run_id: run.id,
        principal_id: run.principal_id,
        command_id: run.command_id,
      },
      `Automation run ${run.status}`,
    );
  else
    await legacyActivityEvents(deps.getCommandDeps())
      .create({
        projectId: run.project_id,
        resourceType: "automation_run",
        resourceId: run.id,
        eventType: `automation.${run.status}`,
        actorType: "agent",
        actorId: run.principal_id,
        source: "api",
        summary: `Automation run ${run.status}`,
        payloadJson: {
          commandId: run.command_id,
          principalId: run.principal_id,
          idempotencyFingerprint: idempotencyFingerprint(run.idempotency_key),
          status: run.status,
        },
      })
      .catch(() => undefined);
  if (run.principal_id.startsWith("extension:")) {
    const extensionId = run.principal_id.slice("extension:".length);
    fireExtensionEventAsync(deps.getCommandDeps(), run.project_id, `${extensionId}.event.automation-run-changed`, {
      runId: run.id,
      commandId: run.command_id,
      status: run.status,
    });
  }
};
