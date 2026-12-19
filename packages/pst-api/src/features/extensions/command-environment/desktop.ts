import { desktopMessageSchema, desktopSignalTable } from "pstdio-api-contracts";
import type { ExtensionContextBase, NavigationTargetPage, ResourceRef } from "pstdio-api-contracts/extension-kernel";
import type { ExtensionsRouteDeps } from "../deps";
import { resolveResourceRecords } from "./resource-resolution";
import type { EnabledSource } from "./types";

const attempts = new WeakMap<object, Map<string, number[]>>();
const admit = (host: object, id: string) => {
  const bySource = attempts.get(host) ?? new Map<string, number[]>();
  const now = Date.now();
  const recent = (bySource.get(id) ?? []).filter((t) => now - t < 60000);
  if (recent.length >= 30) return false;
  bySource.set(id, [...recent, now]);
  if (bySource.size > 1024) bySource.delete(bySource.keys().next().value!);
  attempts.set(host, bySource);
  return true;
};
const declared = (manifest: unknown) =>
  (manifest as { pstdio?: { desktopNotifications?: unknown } } | null)?.pstdio?.desktopNotifications === true;

const authorizedHierarchy = async (
  deps: ExtensionsRouteDeps,
  target: NavigationTargetPage,
  projectId: string,
  extensionId: string,
  signal?: AbortSignal,
) => {
  // Preserve the owner's document selection and page hierarchy. A parent
  // cannot switch projects or extensions, or navigate to another device.
  for (let page: typeof target | undefined = target; page; page = page.parent) {
    const ref = page.resource;
    if (page.page.extensionId !== extensionId || page.intent === "restore") return false;
    if (ref && (ref.device || ref.projectId !== projectId || ref.extensionId !== extensionId)) return false;
    if (page !== target && ref) {
      const parent = await resolveResourceRecords(
        deps,
        { projectId, extensionId, signal, requireReadOnly: true, resourceLinksReadOnly: true },
        [{ type: ref.type, id: ref.id, projectId, extensionId }],
      );
      const match = parent.resolved[0]?.target;
      if (
        match?.kind !== "page" ||
        match.page.extensionId !== extensionId ||
        match.page.id !== page.page.id ||
        match.resource?.type !== ref.type ||
        match.resource.id !== ref.id ||
        match.resource.projectId !== projectId ||
        match.resource.extensionId !== extensionId
      )
        return false;
    }
  }
  return true;
};

export const resolveDesktopDestination = async (
  deps: ExtensionsRouteDeps,
  projectId: string,
  sourceId: string,
  ref: ResourceRef,
  signal?: AbortSignal,
) => {
  const { extensionId, type, id } = ref;
  if (!extensionId || extensionId === "pstdio" || ref.projectId !== projectId) return;
  const enabled = async () => {
    const sources = await deps.extensionService.listEnabledSourcesForProject(projectId);
    return sources.some(
      ({ installedSource: s }) => s.id === sourceId && s.extension_id === extensionId && declared(s.manifest_json),
    );
  };
  if (!(await enabled())) return;
  // Never invoke a configurable opener on activation. Only a declared background
  // read can confirm this exact identity, and only its owner's page is eligible.
  const resource = { extensionId, projectId, type, id };
  const { resolved } = await resolveResourceRecords(
    deps,
    { projectId, extensionId, signal, requireReadOnly: true, resourceLinksReadOnly: true },
    [resource],
  );
  const target = resolved[0]?.target;
  if (target?.kind !== "page" || target.page.extensionId !== extensionId) return;
  const dest = target.resource;
  if (!dest || dest.id !== id || dest.type !== type || dest.extensionId !== extensionId || dest.projectId !== projectId)
    return;
  if (!(await authorizedHierarchy(deps, target, projectId, extensionId, signal))) return;
  if (!(await enabled())) return;
  return { resource: resolved[0]!.resource, target };
};

export const createDesktopApi = (
  deps: ExtensionsRouteDeps,
  input: { projectId: string; extensionId: string; resourceLinksReadOnly?: boolean },
  source: EnabledSource,
): ExtensionContextBase["notifications"] => ({
  async desktop(message) {
    const { projectId, extensionId } = input;
    if (input.resourceLinksReadOnly || !declared(source.installedSource.manifest_json))
      throw new Error("Declare pstdio.desktopNotifications to send desktop alerts from a writable context");
    const payload = desktopMessageSchema.parse(message);
    const sourceId = source.installedSource.id;
    if (!admit(deps.eventBus, sourceId)) return;
    const { runtime } = await deps.extensionRuntimeCatalog.get(projectId);
    if (!runtime.resourceKinds.some((k) => k.extensionId === extensionId && k.localId === payload.target.type))
      throw new Error("Desktop alerts require a resource kind owned by the sending extension");
    if (!(await resolveDesktopDestination(deps, projectId, sourceId, { ...payload.target, projectId, extensionId })))
      throw new Error("No enabled desktop destination for this resource");
    deps.eventBus.emit(desktopSignalTable, "set", {
      ...payload,
      id: crypto.randomUUID(),
      kind: "extension",
      projectId,
      extensionId,
      sourceId,
    });
  },
});
