import type { HostEventMessage } from "../contract";

/**
 * Host-side fan-in for events pushed into one guest webview. Capability
 * implementations `emit` while the frame owns the transport: events emitted
 * before the guest connection is up are buffered and flushed on `bind`.
 */
export interface HostEventPublisher {
  emit(message: HostEventMessage): void;
  bind(sink: (message: HostEventMessage) => void, isFrameCurrent?: () => boolean): void;
  isConnected(): boolean;
  captureConnection(): () => boolean;
  onDisconnect(listener: () => void): () => void;
  /** Drop the current sink and return to buffering until the next bind. */
  unbind(): void;
}

export const createHostEventPublisher = (): HostEventPublisher => {
  let sink: ((message: HostEventMessage) => void) | null = null;
  let revision = 0;
  let isFrameCurrent: (() => boolean) | undefined;
  const pending: HostEventMessage[] = [];
  const disconnectListeners = new Set<() => void>();

  return {
    emit(message) {
      if (sink) sink(message);
      else pending.push(message);
    },
    bind(next, isCurrent) {
      sink = next;
      isFrameCurrent = isCurrent;
      while (pending.length > 0) next(pending.shift() as HostEventMessage);
    },
    isConnected: () => sink !== null && isFrameCurrent?.() !== false,
    captureConnection() {
      const connected = revision;
      const isCurrent = isFrameCurrent;
      return () => connected === revision && isCurrent?.() !== false;
    },
    onDisconnect(listener) {
      disconnectListeners.add(listener);
      return () => disconnectListeners.delete(listener);
    },
    unbind() {
      revision++;
      sink = null;
      isFrameCurrent = undefined;
      for (const listener of disconnectListeners) listener();
    },
  };
};
