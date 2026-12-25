import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { createArtifactService } from "./artifacts";
import { extensionId } from "./events";
import { sites } from "./mounts";

export const artifactOwnerFor = (ctx: Pick<ExtensionContextBase, "extensionId">) =>
  ["pstdio.artifacts", "pstdio.pstdio-artifacts"].includes(ctx.extensionId) ? ctx.extensionId : extensionId;

export const serviceFor = (ctx: ExtensionContextBase) =>
  createArtifactService({
    projectId: ctx.projectId,
    extensionId: ["pstdio.artifacts", "pstdio.pstdio-artifacts"].includes(ctx.extensionId)
      ? ctx.extensionId
      : undefined,
    records: ctx.storage.records,
    snapshots: ctx.artifacts.mount(sites.id),
  });
