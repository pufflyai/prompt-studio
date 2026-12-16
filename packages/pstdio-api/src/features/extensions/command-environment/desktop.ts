import { desktopMessageSchema, desktopSignalTable } from "pstdio-api-contracts/desktop-notifications";
import type { ExtensionContextBase } from "pstdio-api-contracts/extension-kernel";
import type { ExtensionsRouteDeps } from "../deps";
import type { EnabledSource } from "./types";

const attempts = new WeakMap<object, number[]>();
const declared = (manifest: unknown) =>
  (manifest as { pstdio?: { desktopNotifications?: unknown } } | null)?.pstdio?.desktopNotifications === true;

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
    // Limit work before looking up the current installation. The desktop applies its own delivery budget.
    const now = Date.now();
    const recent = (attempts.get(source.installedSource) ?? []).filter((time) => now - time < 60000);
    if (recent.length >= 30) return;
    attempts.set(source.installedSource, [...recent, now]);
    const sourceId = source.installedSource.id;
    const { runtime } = await deps.extensionRuntimeCatalog.get(projectId);
    if (!runtime.resourceKinds.some((k) => k.extensionId === extensionId && k.localId === payload.target.type))
      throw new Error("Desktop alerts require a resource kind owned by the sending extension");
    const enabled = await deps.extensionService.listEnabledSourcesForProject(projectId);
    if (
      !enabled.some(
        (s) =>
          s.instance.id === source.instance.id &&
          s.installedSource.id === sourceId &&
          s.installedSource.extension_id === extensionId &&
          declared(s.installedSource.manifest_json),
      )
    )
      throw new Error("Desktop notification source is no longer enabled");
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
