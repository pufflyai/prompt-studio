import type { CommandExecutionResult } from "@pstdio/sdk/api";
import type { QueryChangeEnvelope } from "@pstdio/sdk/extensions";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { createRuntimeFeed } from "@/lib/sync/runtime-state";
import type { FileRendererRefreshEnvelope } from "@/workbench/public/index";

export interface ExtensionRefreshEvent extends FileRendererRefreshEnvelope, QueryChangeEnvelope {
  id: string;
  projectId?: string;
}

/** Asks views to reload everything. A reset without a project, as after reconnecting, reaches every project. */
export interface ExtensionResetEvent extends QueryChangeEnvelope {}

const eventFeed = createRuntimeFeed<ExtensionRefreshEvent>();
export const projectCompositionChangedEventId = "pstdio.event.project-composition-changed";
const resetFeed = createRuntimeFeed<ExtensionResetEvent>();
export const subscribeToExtensionEventFeed = eventFeed.subscribe;
export const publishExtensionEvent = eventFeed.publish;
export const subscribeToExtensionEventReset = resetFeed.subscribe;
export const publishExtensionEventReset = resetFeed.publish;

export const publishExtensionCommandEvent = (
  response: CommandExecutionResult,
  envelope: Omit<ExtensionRefreshEvent, "id"> & { projectId: string | undefined },
  owner = getRuntimeCollections(),
) => {
  if (owner.isDisposed()) return;
  const changes: (QueryChangeEnvelope & { id: string })[] =
    response.events ?? [...new Set(response.eventIds ?? [])].map((id) => ({ id }));
  for (const change of changes) {
    const { resourceKey: _resourceKey, ...correlation } = envelope;
    const scoped =
      change.resourceKey ||
      change.resourceKeys ||
      change.resourceIds ||
      change.changes ||
      change.membership !== undefined;
    publishExtensionEvent({ ...(scoped ? correlation : envelope), ...change, projectId: envelope.projectId }, owner);
  }
};
