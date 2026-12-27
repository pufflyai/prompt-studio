import {
  createWebviewClient,
  diffEditingState,
  type GuestHost,
  type WebviewEditingSession,
} from "@pstdio/sdk/extensions";
import { useSyncExternalStore } from "react";
import type { commands } from "./state-commands";
import type { ExampleName } from "./state-defaults";
import { examplesChanged } from "./state-events";

export const createExampleStore = <State extends object>(name: ExampleName, initial: State) => {
  let session: WebviewEditingSession<State> | undefined;
  const listeners = new Set<() => void>();
  let onError: (error: unknown) => void = () => {};
  let refreshCurrent = async () => {};
  // Canvas frames have no host editing session; once detached, their edits stay in memory.
  let detached = false;
  let local: State | undefined;
  let previewing = false;
  const getState = () => session?.getSnapshot().value ?? local ?? initial;
  return {
    getState,
    refresh: () => refreshCurrent(),
    getPendingCount: () => {
      const snapshot = session?.getSnapshot();
      return snapshot ? snapshot.revision - snapshot.savedRevision : 0;
    },
    setState(update: Partial<State> | ((state: State) => State)) {
      const state = getState();
      const next = typeof update === "function" ? update(state) : { ...state, ...update };
      const changes = diffEditingState(state, next);
      // The last step of a drag often equals its preview, which is not saved yet.
      if (!changes.length && !previewing) return;
      previewing = false;
      if (session) return session.commit(changes).catch(onError);
      if (!detached) return;
      local = next;
      for (const listener of listeners) listener();
    },
    /** Shows a change in every open view at once and saves nothing. `setState` or `cancelPreview` ends it. */
    preview(update: (state: State) => State) {
      const state = getState();
      const changes = diffEditingState(state, update(state));
      if (!session || !changes.length) return;
      previewing = true;
      void session.preview(changes).catch(onError);
    },
    async cancelPreview() {
      if (!previewing) return;
      previewing = false;
      await session?.cancel();
    },
    /** Keeps edits in memory without a host, so Canvas frames stay explorable. Views never call this. */
    detach() {
      detached = true;
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    connect(host: GuestHost, reportError: (error: unknown) => void, onReady?: () => void) {
      const client = createWebviewClient<typeof commands>(host);
      onError = reportError;
      let active = true;
      let connection: WebviewEditingSession<State> | undefined;
      let unsubscribeSession = () => {};
      const read = async () => (await client.commands["state.read"]({ name })).state as State;
      const ready = (async () => {
        const opened = await client.editing.open({
          key: `example:${name}`,
          initial: await read(),
          save: { commandId: `${host.extensionId}.command.state.update`, params: { name } },
        });
        if (!active) return opened.close();
        session = connection = opened;
        unsubscribeSession = opened.subscribe(() => {
          for (const listener of listeners) listener();
        });
        for (const listener of listeners) listener();
        onReady?.();
      })();
      void ready.catch(onError);
      const refresh = async () => {
        await ready;
        if (active) await connection?.refresh(read);
      };
      refreshCurrent = refresh;
      const unsubscribe = client.events.subscribe(examplesChanged, () => {
        void refresh().catch(onError);
      });
      return () => {
        active = false;
        unsubscribe();
        unsubscribeSession();
        if (session === connection) session = undefined;
        void connection?.close().catch(onError);
      };
    },
  };
};
export const useExampleStore = <State extends object>(store: {
  subscribe(listener: () => void): () => void;
  getState(): State;
}) => useSyncExternalStore(store.subscribe, store.getState, store.getState);
export const initials = (name: string) =>
  name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
