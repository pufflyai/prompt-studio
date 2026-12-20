import { createRoute, z } from "@hono/zod-openapi";
import { upgradeProjectExtensionResponseSchema } from "pstdio-api-contracts";
import { createExtensionUpgradePool, extensionUpgradeNeedsReviewCode } from "pstdio-api-contracts/extension-host";
import { extensionUpgradeConcurrency } from "pstdio-extensions/preparation-client";
import { ExtensionUpgradeUnavailableError } from "../../../services/extension-upgrade-unavailable-error";
import type { AppRouteHandler } from "../../../types";
import { AlwaysEnabledExtensionError } from "../always-on-extensions";
import type { ExtensionsRouteDeps } from "../deps";
import { extensionChangesWorkspaceProvisioning } from "../extension-skill-cleanup";
import { toProjectExtensionInstance } from "../project-extension-instance";
import { ExtensionRuntimeLoadFailedError } from "../project-extension-runtime-snapshot";
import {
  completeUpgradeActivation,
  extensionSourceKey,
  isUpgradeActivated,
  pendingUpgradeActivation,
  prepareUpgradeActivation,
} from "../upgrade-activation";

export const extensionUpgradeErrorSchema = z.object({
  error: z.string(),
  code: z.string().optional(),
});

export const upgradeProjectExtensionRoute = createRoute({
  method: "post",
  path: "/projects/{projectId}/extensions/{instanceId}/upgrade",
  description: "Replace a release-managed extension with the source paired with this Prompt Studio release.",
  tags: ["Extensions"],
  request: {
    params: z
      .object({
        projectId: z.string().openapi({ description: "Project ID" }),
        instanceId: z.string().openapi({ description: "Extension instance ID" }),
      })
      .strict(),
  },
  responses: {
    200: {
      description: "Extension source after the upgrade attempt.",
      content: { "application/json": { schema: upgradeProjectExtensionResponseSchema } },
    },
    400: {
      description: "Release source failed to install or validate.",
      content: { "application/json": { schema: extensionUpgradeErrorSchema } },
    },
    404: {
      description: "Extension instance not found for project.",
      content: { "application/json": { schema: extensionUpgradeErrorSchema } },
    },
    409: {
      description: "Extension source cannot be upgraded by this host.",
      content: {
        "application/json": {
          schema: extensionUpgradeErrorSchema.extend({
            details: z.object({ localEditsConfirmed: z.boolean() }).optional(),
          }),
        },
      },
    },
  },
});

export const upgradeInstance = async (
  deps: ExtensionsRouteDeps,
  service: NonNullable<ExtensionsRouteDeps["extensionUpgradeService"]>,
  projectId: string,
  instanceId: string,
  perform = service.upgrade,
) => {
  const before = await deps.extensionService.getProjectExtensionInstance(projectId, instanceId);
  if (!before) return null;
  const pending = await pendingUpgradeActivation(deps, projectId, before);
  if (pending) {
    if (!isUpgradeActivated(deps.extensionRuntimeCatalog.readPublishedSnapshot(projectId), before))
      deps.extensionRuntimeCatalog.invalidate({
        projectId,
        sourcePath: before.installedSource.source_path,
        reason: "source_reloaded",
      });
    await completeUpgradeActivation(deps, projectId, before, pending.operation, pending.workspaceRefresh);
    return {
      changed: false,
      extension: toProjectExtensionInstance(before.instance, before.installedSource, undefined, {
        canUpgrade: false,
        extensionApiMode: deps.extensionApiMode,
      }),
    };
  }
  const hadWorkspaceContributions =
    before.instance.enabled && (await extensionChangesWorkspaceProvisioning(deps, before.installedSource));
  const operation = await prepareUpgradeActivation(deps, projectId, before);
  const result = await perform(projectId, instanceId);
  if (!result) return null;
  // A toggle or uninstall may have completed while preparing the source.
  const current = await deps.extensionService.getProjectExtensionInstance(projectId, result.instance.id);
  if (!current) return null;
  const versionIsCurrent = extensionSourceKey(result.installedSource) === extensionSourceKey(current.installedSource);
  const needsWorkspaceRefresh =
    result.changed &&
    current.instance.enabled &&
    (!before.instance.enabled ||
      hadWorkspaceContributions ||
      (await extensionChangesWorkspaceProvisioning(deps, current.installedSource)));
  await completeUpgradeActivation(deps, projectId, current, operation, needsWorkspaceRefresh);
  return {
    changed: result.changed,
    extension: toProjectExtensionInstance(current.instance, current.installedSource, undefined, {
      extensionApiMode: deps.extensionApiMode,
      canUpgrade: versionIsCurrent ? false : await service.canUpgrade(current.installedSource),
    }),
  };
};

export const upgradeProjectExtensionHandler = (
  deps: ExtensionsRouteDeps,
): AppRouteHandler<typeof upgradeProjectExtensionRoute> => {
  const runUpgrade = createExtensionUpgradePool(extensionUpgradeConcurrency);
  const inFlight = new Map<string, ReturnType<typeof upgradeInstance>>();
  return async (c) => {
    const { projectId, instanceId } = c.req.valid("param");
    const service = deps.extensionUpgradeService;
    if (!service) return c.json({ error: "This Prompt Studio host does not support extension upgrades." }, 409);
    const key = JSON.stringify([projectId, instanceId]);
    try {
      let pending = inFlight.get(key);
      if (!pending) {
        pending = runUpgrade(() => upgradeInstance(deps, service, projectId, instanceId)).finally(() =>
          inFlight.delete(key),
        );
        inFlight.set(key, pending);
      }
      const result = await pending;
      if (!result) return c.json({ error: `Extension instance not found: ${instanceId}` }, 404);
      return c.json(result, 200);
    } catch (error) {
      const failure = upgradeFailure(error);
      return c.json(failure.body, failure.status);
    }
  };
};

const upgradeFailure = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof Error && error.name === "ExtensionUpgradeLocalEditsError")
    return {
      body: { error: message, code: extensionUpgradeNeedsReviewCode, details: { localEditsConfirmed: true } },
      status: 409 as const,
    };
  if (error instanceof Error && error.name === "ExtensionUpgradeNeedsReviewError")
    return { body: { error: message, code: extensionUpgradeNeedsReviewCode }, status: 409 as const };
  if (error instanceof ExtensionRuntimeLoadFailedError) {
    const cause = error.cause instanceof Error ? ` ${error.cause.message.replace(/\.?$/, ".")}` : "";
    return {
      body: {
        error: `The extension source was registered but could not be activated.${cause} Retry the upgrade to reconcile it.`,
        code: error.code,
      },
      status: 400 as const,
    };
  }
  return {
    body: { error: message },
    status:
      error instanceof ExtensionUpgradeUnavailableError || error instanceof AlwaysEnabledExtensionError
        ? (409 as const)
        : (400 as const),
  };
};
