import type { WorkbenchExtensionControlsRendererRecord } from "pst-api-contracts";
import { controlsQueryResultSchema } from "pst-api-contracts";
import { text } from "pst-extensions/workbench";
import type { Disposable, ResourceRef } from "../../model";
import type { WorkbenchExtensionCommandContext } from "../host/workbench-extension-command";
import { createExtensionSlot, executeWorkbenchExtensionCommand } from "../host/workbench-extension-command";
import { viewComposition } from "./view-content";

import { mapViewToolbarActions } from "./view-toolbar-actions";

const localize = (value: unknown, fallback = "") => text(value as Parameters<typeof text>[0], fallback);
export interface WorkbenchExtensionControlsAdapter {
  /** Supply a fallback resource when the widget placement carries none. */
  resolveResource?: (record: WorkbenchExtensionControlsRendererRecord) => ResourceRef | undefined;
}
const registerControlsRenderer = (
  context: WorkbenchExtensionCommandContext,
  record: WorkbenchExtensionControlsRendererRecord,
  adapter: WorkbenchExtensionControlsAdapter,
) => {
  const slot = createExtensionSlot({
    id: record.id,
    kind: "renderer",
    projectId: context.projectId,
    context: { controlsRendererId: record.id },
  });
  const run = (
    commandId: string | undefined,
    params: Record<string, unknown>,
    resource?: ResourceRef,
    signal?: AbortSignal,
    pageParams?: import("@pstdio/sdk/extensions").PageParams,
  ) =>
    commandId
      ? executeWorkbenchExtensionCommand(context, commandId, {
          params: {
            renderer: {
              rendererId: record.id,
              ...(pageParams ? { pageParams } : {}),
              projectId: context.projectId,
              ...(resource ? { resource: resource } : {}),
              invocation: { placement: "visible" },
            },
            ...params,
          },
          resource,
          signal,
          slot,
          metadata: { controlsRendererId: record.id },
        })
      : Promise.resolve(undefined);
  return context.workbench.views.registerView({
    id: record.id,
    ...viewComposition(record),
    header: record.headerViewId ? { viewId: record.headerViewId } : undefined,
    title: localize(record.title, record.id),
    icon: record.icon,
    body: {
      kind: "controls",
      toolbarActions: mapViewToolbarActions(record),
      queryEvents: record.refreshEventIds,
      queryScope: { projectId: context.projectId, extensionId: record.extensionId },
      emptyTitle: localize(record.emptyTitle, ""),
      emptyDescription: localize(record.emptyDescription, ""),
      defaultValues: record.defaultValues,
      density: record.density,
      executeQuery: async (resource, signal, pageParams, supportsCredentialFields, locale) => {
        const value = await run(
          record.queryHandlerId,
          { ...(supportsCredentialFields && { supportsCredentialFields }), ...(locale && { locale }) },
          resource ?? adapter.resolveResource?.(record),
          signal,
          pageParams,
        );
        const result = controlsQueryResultSchema.safeParse(value);
        if (!result.success) {
          const fields = result.error.issues
            .map((issue) => `body.query.${issue.path.join(".")}: ${issue.message}`)
            .join("; ");
          throw new Error(
            `Extension "${record.extensionId}" view "${record.id}" has invalid controls. Expected serializable control declarations. ${fields}`,
          );
        }
        return result.data;
      },
      updateValue: record.valueChangeHandlerId
        ? ({ controlId, value, values, resource }) =>
            run(record.valueChangeHandlerId, { controlId, value, values }, resource).then(() => undefined)
        : undefined,
      apply: record.applyHandlerId
        ? ({ values, resource, validateOnly }) =>
            run(record.applyHandlerId, { values, ...(validateOnly && { validateOnly }) }, resource).then(
              () => undefined,
            )
        : undefined,
      reset: record.resetHandlerId
        ? ({ controlIds, resource }) => run(record.resetHandlerId, { controlIds }, resource).then(() => undefined)
        : undefined,
    },
  });
};
// Bridges serializable controls renderer metadata into live workbench controls renderers
// (wiring each query/update/apply/reset command id to command execution), and registers a
// panel widget for every panel that places one.
export const registerWorkbenchExtensionControlsRenderers = (
  context: WorkbenchExtensionCommandContext,
  records: WorkbenchExtensionControlsRendererRecord[],
  adapter: WorkbenchExtensionControlsAdapter = {},
): Disposable => {
  const disposables: Disposable[] = [];
  for (const record of records) disposables.push(registerControlsRenderer(context, record, adapter));
  return {
    dispose() {
      for (let index = disposables.length - 1; index >= 0; index -= 1) disposables[index]?.dispose();
    },
  };
};
