import { apiClientOptions } from "@/lib/api";
import { releaseRuntimeCollections, retainRuntimeCollections } from "./collections";
import { startSync } from "./sync-client";

// The initial snapshot can arrive during window setup, before React subscribes.
// Own the stream for exactly the same lifetime as the workbenches it feeds.
export const connectDashboardSync = (connection = apiClientOptions(), start = startSync) => {
  const collections = retainRuntimeCollections(connection);
  const subscribers = new Set<() => void>();
  let connected = true;
  const setConnected = (value: boolean) => {
    if (connected === value) return;
    connected = value;
    for (const listener of subscribers) listener();
  };
  try {
    collections.getAllCollections();
    const client = start(
      connection.baseUrl,
      {
        onConnected() {
          collections.markInitialCollectionsSyncComplete();
          setConnected(true);
        },
        onDisconnected: () => setConnected(false),
        onConnectionLost: () => setConnected(false),
      },
      connection,
    );
    return {
      collections,
      subscribe(listener: () => void) {
        subscribers.add(listener);
        return () => {
          subscribers.delete(listener);
        };
      },
      getSnapshot: () => connected,
      dispose() {
        subscribers.clear();
        client.close();
        return releaseRuntimeCollections(connection);
      },
    };
  } catch (error) {
    void releaseRuntimeCollections(connection);
    throw error;
  }
};
