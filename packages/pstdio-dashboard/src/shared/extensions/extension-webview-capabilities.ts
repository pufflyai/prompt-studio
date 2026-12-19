import type { NativeDocumentTarget } from "pstdio-api-contracts";
import { getApiClient } from "@/lib/api";
import { getPerformanceDiagnosticsAdapter } from "@/shared/app/performance-diagnostics";
import {
  createWorkbenchWebviewHostAdapters,
  type ExtensionWebviewHostAdapters,
  type WebviewFrameVisibility,
} from "@/workbench/public/extensions";
import type { WorkbenchCore, WorkbenchPanelInstance } from "@/workbench/public/index";
import { createAccountAdapter } from "./account-capability";
import { createArtifactsReadAdapter } from "./artifact-read-capability";
import { createCommandsDiscoverCapability } from "./commands-discover-capability";
import { createExtensionFileCapabilities } from "./extension-file-capabilities";
import { createHarnessReadCapability } from "./harness-read-capability";

interface CreateDashboardExtensionWebviewAdaptersInput {
  base: ExtensionWebviewHostAdapters;
  queryAuthority?: { id: string; assertCurrent(): void };
  extensionId: string;
  extensionInstanceId?: string;
  projectId?: string;
  webviewId: string;
  textTarget?: NativeDocumentTarget;
  isBackgroundRead?(commandId: string): boolean;
  frameVisibility?: WebviewFrameVisibility;
  workbench?: WorkbenchCore;
  placement?: WorkbenchPanelInstance;
  ownedPreferences?: Parameters<typeof createWorkbenchWebviewHostAdapters>[0]["ownedPreferences"];
}

export const createDashboardExtensionWebviewAdapters = (input: CreateDashboardExtensionWebviewAdaptersInput) => {
  const owner =
    input.projectId && input.extensionInstanceId
      ? { projectId: input.projectId, extensionInstanceId: input.extensionInstanceId }
      : undefined;
  const workbenchAdapters = input.workbench
    ? createWorkbenchWebviewHostAdapters({
        ...input,
        workbench: input.workbench,
        hostEvents: input.base.hostEvents,
        textEditing: getApiClient().textEditing,
        executeCommand: input.base.executeCommand,
      })
    : undefined;
  return {
    ...workbenchAdapters,
    ...input.base,
    executeCommand: workbenchAdapters?.executeCommand ?? input.base.executeCommand,
    performance: input.workbench ? getPerformanceDiagnosticsAdapter(input.workbench.settings) : undefined,
    harnesses: input.projectId ? { read: createHarnessReadCapability(input.projectId) } : undefined,
    commandContracts: input.projectId ? { discover: createCommandsDiscoverCapability(input.projectId) } : undefined,
    account: createAccountAdapter(input.projectId),
    files: owner ? createExtensionFileCapabilities(owner) : undefined,
    artifacts: owner ? { read: createArtifactsReadAdapter({ ...owner, webviewId: input.webviewId }) } : undefined,
  } satisfies ExtensionWebviewHostAdapters;
};
