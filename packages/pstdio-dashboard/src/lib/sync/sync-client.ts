import { createClient, parseSyncDeleteEvent as parseSdkSyncDeleteEvent, type SyncWriter } from "@pstdio/sdk/client";
import type { ResourceAnchorChangeEvent, ResourceRemovedEvent } from "@pstdio/sdk/extensions";
import { desktopSignalTable } from "pstdio-api-contracts/desktop-notifications";
import { queryChangeEnvelopeSchema } from "pstdio-api-contracts/extension-kernel";
import { apiClientOptions } from "@/lib/api";
import {
  projectCompositionChangedEventId,
  publishExtensionEvent,
  publishExtensionEventReset,
} from "@/shared/extensions/extension-webview-broadcast";
import { publishResourceAnchorChange } from "@/shared/extensions/resource-anchor-feed";
import { publishResourceRemoval } from "@/shared/extensions/resource-removal-feed";
import { getRuntimeCollections } from "./collections";
import { publishDesktopSignal, resetDesktopSignals } from "./desktop-signals";

interface SyncCallbacks {
  onConnected?: () => void;
  onDisconnected?: () => void;
  onConnectionLost?: () => void;
}

const HEARTBEAT_INTERVAL_MS = 10_000;
const HEARTBEAT_THRESHOLD = 3;

export const parseSyncDeleteEvent = parseSdkSyncDeleteEvent;

export const createDashboardSyncWriterProvider = (collections = getRuntimeCollections()) => {
  const events: Record<string, SyncWriter> = {
    [desktopSignalTable]: {
      truncateAndWrite: () => undefined,
      upsert: (row) => publishDesktopSignal(collections, row),
      remove: () => undefined,
    },
    webview_preferences: {
      truncateAndWrite: () => undefined,
      upsert: (row) => {
        if (typeof row.name !== "string" || typeof row.extension_id !== "string") return;
        publishExtensionEvent(
          {
            id: "preferences.changed",
            extensionId: row.extension_id,
            resourceIds: [row.name],
            ...((row.scope_type === "project" || row.scope_type === "device") && typeof row.scope_id === "string"
              ? { projectId: row.scope_id }
              : {}),
          },
          collections,
        );
      },
      remove: () => publishExtensionEventReset({}, collections),
    },
    extension_events: {
      truncateAndWrite: () => undefined,
      upsert: (row) => {
        const eventId = typeof row.eventId === "string" ? row.eventId : undefined;
        const projectId = typeof row.projectId === "string" ? row.projectId : undefined;
        if (eventId === "pstdio.event.storage-changed") {
          publishExtensionEventReset(
            { ...(queryChangeEnvelopeSchema.safeParse(row).data ?? {}), projectId },
            collections,
          );
          return;
        }
        if (eventId)
          publishExtensionEvent(
            { ...(queryChangeEnvelopeSchema.safeParse(row).data ?? {}), id: eventId, projectId },
            collections,
          );
      },
      remove: () => undefined,
    },
    resource_anchor_events: {
      truncateAndWrite: () => undefined,
      upsert: (row) => publishResourceAnchorChange(row as unknown as ResourceAnchorChangeEvent, collections),
      remove: () => undefined,
    },
    resource_events: {
      truncateAndWrite: () => undefined,
      upsert: (row) => publishResourceRemoval((row as unknown as ResourceRemovedEvent).resource, collections),
      remove: () => undefined,
    },
  };
  return { getWriter: (table: string) => events[table] ?? collections.getWriter(table) };
};

export const startSync = (apiUrl: string, callbacks: SyncCallbacks = {}, options = apiClientOptions()) => {
  const connection = { ...options, baseUrl: apiUrl };
  const collections = getRuntimeCollections(connection);
  return createClient(connection).sync.start({
    ...createDashboardSyncWriterProvider(collections),
    heartbeatIntervalMs: HEARTBEAT_INTERVAL_MS,
    heartbeatThreshold: HEARTBEAT_THRESHOLD,
    ...callbacks,
    onConnected: () => {
      resetDesktopSignals(collections);
      publishExtensionEventReset({}, collections);
      publishExtensionEvent({ id: projectCompositionChangedEventId }, collections);
      callbacks.onConnected?.();
    },
  });
};
