import type { JsonObject, ResourceAnchorValidationInput, ResourceRef } from "pstdio-api-contracts/extension-kernel";
import { createCommandRunner } from "pstdio-extensions";
import type { ExtensionsRouteDeps } from "../deps";
import { resolveCommandWorkspaceDir } from "../execute-project-extension-command";
import { createExtensionLogger, logCommandFailure } from "../extension-logger";
import {
  authorizeRuntimeInvocation,
  runtimeInvocationGuard,
  runWithRuntimeSnapshot,
} from "../project-runtime-execution";
import { createCommandEnvironment } from "./index";

export const runAnchorValidator = async (
  deps: ExtensionsRouteDeps,
  projectId: string,
  commandId: string,
  resource: ResourceRef,
  params: ResourceAnchorValidationInput,
) => {
  await runWithRuntimeSnapshot(
    () => deps.extensionRuntimeCatalog.get(projectId),
    { commandId },
    async (snapshot) => {
      const workspace = await deps.workspaceService.getDefault(projectId);
      const runner = createCommandRunner(snapshot.runtime, {
        guardInvocation: runtimeInvocationGuard(snapshot),
        authorizeInvocation: authorizeRuntimeInvocation(snapshot),
        onCommandFailure: logCommandFailure,
        createLogger: createExtensionLogger,
        buildEnvironment: (input) =>
          createCommandEnvironment(deps, snapshot.enabledSources, {
            ...input,
            project: snapshot.project,
            settings: snapshot.runtime.settings,
            resourceLinksReadOnly: true,
          }),
      });
      const outcome = await runner.execute({
        commandId,
        projectId,
        resource,
        params: params as unknown as JsonObject,
        source: "api",
        workspaceId: workspace?.id,
        workspaceDir: workspace ? resolveCommandWorkspaceDir(workspace) : undefined,
      });
      if (!outcome.ok) throw new Error(outcome.reason);
      const verdict = outcome.value as { allowed?: boolean; reason?: string } | undefined;
      if (verdict?.allowed !== true) throw new Error(verdict?.reason ?? "Anchor change was rejected by its owner.");
    },
  );
};
