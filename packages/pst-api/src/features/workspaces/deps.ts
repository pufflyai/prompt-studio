import type { RouteDeps } from "../deps";
import type { ExtensionRuntimeDeps } from "../extensions/deps";
import type { WorkspaceProviderRuntime } from "./workspace-provider-runtime";

export type WorkspacesRouteDeps = ExtensionRuntimeDeps & { workspaceProviderRuntime?: WorkspaceProviderRuntime };

export type WorkspaceMergeRouteDeps = WorkspacesRouteDeps & Pick<RouteDeps, "workspaceMergeReceipts">;
