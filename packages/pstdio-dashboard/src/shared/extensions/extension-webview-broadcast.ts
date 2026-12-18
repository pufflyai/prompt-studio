import type { CommandExecutionResult } from "@pstdio/sdk/api";
import type { QueryChangeEnvelope } from "@pstdio/sdk/extensions";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { createRuntimeFeed, createRuntimeState } from "@/lib/sync/runtime-state";
import type { FileRendererRefreshEnvelope } from "@/workbench/public/index";

export interface ExtensionCommandEvent {
  commandId: string;
  extensionId: string;
  outcome: CommandExecutionResult["outcome"];
  tick: number;
}

const commandFeed = createRuntimeFeed<ExtensionCommandEvent>();
export interface ExtensionRefreshEvent extends FileRendererRefreshEnvelope, QueryChangeEnvelope {
  id: string;
  projectId?: string;
}

/** Asks views to reload everything. A reset without a project, as after reconnecting, reaches every project. */
export interface ExtensionResetEvent extends QueryChangeEnvelope {}

const eventFeed = createRuntimeFeed<ExtensionRefreshEvent>();
export const projectCompositionChangedEventId = "pstdio.event.project-composition-changed";
const resetFeed = createRuntimeFeed<ExtensionResetEvent>();
const commandTicks = createRuntimeState(() => ({ tick: 0 }));
export const subscribeToExtensionCommandFeed = commandFeed.subscribe;
export const subscribeToExtensionEventFeed = eventFeed.subscribe;
export const publishExtensionEvent = eventFeed.publish;
export const subscribeToExtensionEventReset = resetFeed.subscribe;
export const publishExtensionEventReset = resetFeed.publish;

export const publishExtensionCommandEvent = (
  response: CommandExecutionResult,
  envelope: Omit<ExtensionRefreshEvent, "id"> & { projectId: string | undefined },
  owner = getRuntimeCollections(),
  options?: { publishOutcome?: false },
) => {
  if (owner.isDisposed()) return;
  if (options?.publishOutcome !== false) {
    const state = commandTicks(owner);
    state.tick += 1;
    const event: ExtensionCommandEvent = {
      commandId: response.commandId,
      extensionId: response.extensionId,
      outcome: response.outcome,
      tick: state.tick,
    };
    commandFeed.publish(event, owner);
  }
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
