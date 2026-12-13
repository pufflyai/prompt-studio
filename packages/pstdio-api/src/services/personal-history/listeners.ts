import { normalizeMessageResults, type SessionMessage } from "pstdio-api-contracts";
import type { createPersonalIdentity } from "./identity";

/** History follows accepted principals; other identity revision invalidations keep live readers. */
export const createHistoryListeners = (account: ReturnType<typeof createPersonalIdentity>) => {
  type MessageListener = (update: { index: number; message: SessionMessage; live: boolean }) => void;
  const messageListeners = new Map<string, Set<MessageListener>>();
  const indexListeners = new Map<string, Set<() => void>>();
  const readerProjects = new Map<string, string>();
  const readerListeners = new Set<() => void>();
  const readersChanged = () => {
    if (closed) return;
    for (const listener of readerListeners) listener();
  };
  let acceptedVersion = account.version;
  let closed = false;
  let closing: Promise<void> | undefined;
  const stopIdentity = account.watch(() => {
    if (closed || acceptedVersion === account.version) return;
    acceptedVersion = account.version;
    messageListeners.clear();
    readerProjects.clear();
    readersChanged();
  });
  const assertOpen = () => {
    if (closed) throw new Error("Personal history is closed");
  };
  return {
    close() {
      if (closing) return closing;
      const completion = Promise.withResolvers<void>();
      closing = completion.promise;
      closed = true;
      messageListeners.clear();
      indexListeners.clear();
      readerProjects.clear();
      readerListeners.clear();
      try {
        stopIdentity();
        completion.resolve();
      } catch (error) {
        completion.reject(error);
      }
      return closing;
    },
    /** Runs for each message another device completed or is streaming in this session. */
    readingSessions(projectId: string) {
      return [...readerProjects].filter(([, project]) => project === projectId).map(([id]) => id);
    },
    watchReaders(listener: () => void) {
      assertOpen();
      readerListeners.add(listener);
      return () => {
        readerListeners.delete(listener);
      };
    },
    watchMessages(sessionId: string, listener: MessageListener, projectId?: string) {
      assertOpen();
      const listeners = messageListeners.get(sessionId) ?? new Set();
      listeners.add(listener);
      messageListeners.set(sessionId, listeners);
      if (projectId) readerProjects.set(sessionId, projectId);
      readersChanged();
      return () => {
        listeners.delete(listener);
        if (!listeners.size && messageListeners.get(sessionId) === listeners) {
          messageListeners.delete(sessionId);
          readerProjects.delete(sessionId);
          readersChanged();
        }
      };
    },
    messageReceived(sessionId: string, update: { index: number; message: SessionMessage; live: boolean }) {
      if (closed) return;
      const normalized = { ...update, message: normalizeMessageResults(update.message) };
      for (const listener of messageListeners.get(sessionId) ?? []) listener(normalized);
    },
    watchVisibleIndex(projectId: string, listener: () => void) {
      assertOpen();
      const listeners = indexListeners.get(projectId) ?? new Set();
      indexListeners.set(projectId, listeners);
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (!listeners.size && indexListeners.get(projectId) === listeners) indexListeners.delete(projectId);
      };
    },
    visibleIndexChanged(projectId: string) {
      if (closed) return;
      for (const listener of indexListeners.get(projectId) ?? []) listener();
    },
  };
};
