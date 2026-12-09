import { resourceKey } from "@pstdio/sdk/extensions";
import {
  dashboardActiveResourceIdContextKey,
  dashboardActiveResourceKindContextKey,
  dashboardActiveResourceMetadataContextKey,
} from "@/shared/extensions/workbench-extension-contributions";
import {
  type WorkbenchModuleContext,
  workbenchResourceIdContextKey,
  workbenchResourceMetadataContextKey,
  workbenchResourceOwnerContextKey,
  workbenchResourceTypeContextKey,
} from "@/workbench/public/index";

const isContextPrimitive = (value: unknown) =>
  typeof value === "string" || typeof value === "number" || typeof value === "boolean";
export const syncActiveResourceContext = (ctx: WorkbenchModuleContext) => {
  const activeMetadataKeys = new Set<string>();
  const clearMetadataContext = () => {
    for (const key of activeMetadataKeys) ctx.context.delete(key);
    activeMetadataKeys.clear();
  };
  const applyResource = () => {
    const resource = ctx.getPrimaryResource();
    clearMetadataContext();
    if (!resource) {
      ctx.context.delete(dashboardActiveResourceKindContextKey);
      ctx.context.delete(dashboardActiveResourceIdContextKey);
      ctx.context.delete(workbenchResourceTypeContextKey);
      ctx.context.delete(workbenchResourceIdContextKey);
      ctx.context.delete(workbenchResourceOwnerContextKey);
      return;
    }
    ctx.context.set(dashboardActiveResourceKindContextKey, resource.type);
    ctx.context.set(dashboardActiveResourceIdContextKey, resource.id ?? resourceKey(resource));
    ctx.context.set(workbenchResourceTypeContextKey, resource.type);
    ctx.context.set(workbenchResourceOwnerContextKey, resource.extensionId);
    ctx.context.set(workbenchResourceIdContextKey, resource.id ?? resourceKey(resource));
    for (const [key, value] of Object.entries(resource.metadata ?? {})) {
      if (!isContextPrimitive(value)) continue;
      const dashboardContextKey = dashboardActiveResourceMetadataContextKey(key);
      const workbenchContextKey = workbenchResourceMetadataContextKey(key);
      activeMetadataKeys.add(dashboardContextKey);
      activeMetadataKeys.add(workbenchContextKey);
      ctx.context.set(dashboardContextKey, value);
      ctx.context.set(workbenchContextKey, value);
    }
  };
  applyResource();
  const subscription = ctx.onDidChangePrimaryResource(applyResource);
  return {
    dispose() {
      subscription.dispose();
      clearMetadataContext();
      ctx.context.delete(dashboardActiveResourceKindContextKey);
      ctx.context.delete(dashboardActiveResourceIdContextKey);
      ctx.context.delete(workbenchResourceTypeContextKey);
      ctx.context.delete(workbenchResourceIdContextKey);
    },
  };
};
