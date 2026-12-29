import { type ExtensionContextBase, qualifyRef, type ResourceRef } from "@pstdio/sdk/extensions";
import type { Instance } from "./instances";
import { deployedInstanceKind, deployedMachineKind } from "./resources";

const owner = "pstdio.cloud-control";
export const deployedConnectionId = "deployed-controller";
export const instancesPageRef = qualifyRef(owner, { kind: "page", id: "instances" });
export const instancePageRef = qualifyRef(owner, { kind: "page", id: "instance" });
export const instanceTarget = (projectId: string, instance: Pick<Instance, "id" | "name">) => ({
  kind: "page" as const,
  page: instancePageRef,
  resource: { type: "instance", extensionId: owner, projectId, id: instance.id, label: instance.name, icon: "server" },
});
export const catalogPageRef = qualifyRef(owner, { kind: "page", id: "catalog" });
export const deployedPageRef = qualifyRef(owner, { kind: "page", id: "deployed" });
export const deployedInstanceResource = (ctx: Pick<ExtensionContextBase, "extensionId" | "projectId">, label: string) =>
  ({
    type: deployedInstanceKind.id,
    extensionId: ctx.extensionId,
    projectId: ctx.projectId,
    id: deployedConnectionId,
    label,
    icon: "cloud",
  }) satisfies ResourceRef;
export const deployedInstanceTarget = (
  ctx: Pick<ExtensionContextBase, "extensionId" | "projectId">,
  label: string,
) => ({ kind: "page" as const, page: deployedPageRef, resource: deployedInstanceResource(ctx, label) });
export const deployedMachinePageRef = qualifyRef(owner, { kind: "page", id: "deployed-machine" });
export const templatePageRef = qualifyRef(owner, { kind: "page", id: "template" });
export const templateTarget = (projectId: string, path: string) => ({
  kind: "page" as const,
  page: templatePageRef,
  resource: {
    type: "template",
    extensionId: owner,
    projectId,
    id: path,
    label: path.split("/").pop() ?? path,
    icon: "package",
  },
});

export const cloudMachineResourceId = (account: string, id: string) => `cloud.${account}.${id}`;
const cloudMachineId = /^cloud\.([A-Za-z0-9_-]{43})\.(.+)$/;
// Workspaces that a manually configured test runner started. Only that runner's connection can reach them.
const runnerPrefix = "runner.";
export const runnerMachineResourceId = (id: string) => `${runnerPrefix}${id}`;

export function deployedMachineId(id: string | undefined) {
  if (id?.startsWith(runnerPrefix)) return id.slice(runnerPrefix.length);
  return id === undefined ? undefined : (cloudMachineId.exec(id)?.[2] ?? id);
}

export function selectedWorkspaceSignIn(resource: ResourceRef | undefined, requestedId?: string) {
  if (requestedId?.startsWith(runnerPrefix)) return "runner";
  const accountFromRequest = requestedId && cloudMachineId.exec(requestedId)?.[1];
  if (accountFromRequest && requestedId !== resource?.id) return `account:${accountFromRequest}`;
  const account = resource?.id && cloudMachineId.exec(resource.id)?.[1];
  if (account) return `account:${account}`;
  if (resource?.id?.startsWith(runnerPrefix)) return "runner";
  const expected = resource?.metadata?.expectedCloudSignIn;
  if (typeof expected === "string") return expected;
  // Saved workspace references from before account access used the operator connection.
  return resource?.type === deployedMachineKind.id ? "legacy" : undefined;
}

export function workspaceMutationSignIn(resource: ResourceRef | undefined) {
  const generation = resource?.metadata?.expectedCloudSignIn;
  return typeof generation === "string" ? generation : selectedWorkspaceSignIn(resource);
}
