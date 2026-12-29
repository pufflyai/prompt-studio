import type { ResourceAnchor } from "pst-api-contracts/extension-kernel";
import {
  defaultLocalWorkspaceCapabilities,
  folderWorkspaceCapabilities,
  type WorkspaceCapabilities,
  type WorkspaceProviderError,
  type WorkspaceProviderRef,
  type WorkspaceProviderState,
} from "../../../db/schemas.pg";

type JsonObject = Record<string, unknown>;

export type CreateInput = {
  project_id: string;
  shorthand_base: string;
  anchors?: ResourceAnchor[];
  name?: string;
  branch?: string;
  root_path?: string;
  provider_id?: string;
  provider_params_json?: JsonObject;
  provider_state?: WorkspaceProviderState;
  provider_operation_id?: string;
  provider_operation_kind?: "create" | "cancel" | "archive" | "delete";
};

const nowTimestamp = () => new Date().toISOString();

const getAttemptNumber = (shorthandBase: string, workspaceShorthand: string) => {
  const prefix = `${shorthandBase}_A`;
  if (!workspaceShorthand.startsWith(prefix)) return null;
  const suffix = workspaceShorthand.slice(prefix.length);
  return /^\d+$/.test(suffix) ? Number(suffix) : null;
};

export const nextWorkspaceShorthand = (shorthandBase: string, existingShorthands: string[]) => {
  const maxAttempt = existingShorthands.reduce(
    (max, shorthand) => Math.max(max, getAttemptNumber(shorthandBase, shorthand) ?? 0),
    0,
  );
  return `${shorthandBase}_A${maxAttempt + 1}`;
};

export const buildWorkspaceRecord = (input: {
  project_id: string;
  shorthand: string;
  name?: string;
  branch?: string;
  root_path?: string;
  is_default?: boolean;
  anchors?: ResourceAnchor[];
  provider_id?: string;
  provider_params_json?: JsonObject;
  provider_ref_json?: WorkspaceProviderRef | null;
  provider_state?: WorkspaceProviderState;
  execution_kind?: "local" | "remote";
  provider_operation_id?: string | null;
  provider_operation_kind?: "create" | "cancel" | "archive" | "delete" | null;
  provider_error_json?: WorkspaceProviderError | null;
  provider_capabilities_json?: WorkspaceCapabilities;
  display_path?: string | null;
}) => {
  const timestamp = nowTimestamp();
  return {
    id: crypto.randomUUID(),
    project_id: input.project_id,
    name: input.name ?? input.shorthand,
    branch: input.branch ?? null,
    root_path: input.root_path ?? null,
    provider_id: input.provider_id ?? "pstdio.root",
    provider_params_json: input.provider_params_json ?? {},
    provider_ref_json: input.provider_ref_json ?? null,
    provider_state: input.provider_state ?? "ready",
    execution_kind: input.execution_kind ?? "local",
    provider_operation_id: input.provider_operation_id ?? null,
    provider_operation_kind: input.provider_operation_kind ?? null,
    provider_error_json: input.provider_error_json ?? null,
    provider_capabilities_json:
      input.provider_capabilities_json ??
      (!input.provider_id || input.provider_id === "pstdio.root"
        ? folderWorkspaceCapabilities
        : defaultLocalWorkspaceCapabilities),
    display_path: input.display_path ?? input.root_path ?? null,
    is_default: input.is_default ?? false,
    archived: false,
    workspace_shorthand: input.shorthand,
    initializing: false,
    setup_error: null,
    startup_log_file_id: null,
    created_at: timestamp,
    updated_at: timestamp,
    deleted_at: null,
  };
};
