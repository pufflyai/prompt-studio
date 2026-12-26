import { type ControlValueMap, resourceKey } from "@pstdio/sdk/extensions";
import type { HostEventPublisher } from "pst-extensions/bridge/host";
import type { ResourceRef, WorkbenchCore } from "../../model";

interface LiveControlsAddress {
  projectId?: string;
  view: string;
  resource?: ResourceRef;
}

const nothing: ControlValueMap = {};

const createChannel = (view: string) => {
  const guests = new Map<HostEventPublisher, ControlValueMap>();
  const editors = new Map<object, ControlValueMap>();
  const listeners = new Set<() => void>();
  let shown = nothing;
  let edits = nothing;
  const update = () => {
    shown = guests.size ? Object.assign({}, ...guests.values()) : nothing;
    for (const listener of listeners) listener();
  };
  const send = (events: HostEventPublisher) => events.emit({ scope: "controls.live", payload: { view, edits } });
  return {
    show(events: HostEventPublisher, values: ControlValueMap) {
      const joined = !guests.has(events);
      guests.set(events, values);
      update();
      if (!joined) return;
      const stop = events.onDisconnect(() => {
        stop();
        guests.delete(events);
        update();
      });
      if (Object.keys(edits).length) send(events);
    },
    /** The same controls view can be open twice. Each one replaces only its own edits. */
    edit(editor: object, next: ControlValueMap) {
      if (!editors.has(editor) && !Object.keys(next).length) return;
      if (Object.keys(next).length) editors.set(editor, next);
      else editors.delete(editor);
      edits = editors.size ? Object.assign({}, ...editors.values()) : nothing;
      for (const events of guests.keys()) send(events);
      for (const listener of listeners) listener();
    },
    getShown: () => shown,
    getEdits: () => edits,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};

const createLiveControls = () => {
  const channels = new Map<string, ReturnType<typeof createChannel>>();
  const channel = ({ projectId, view, resource }: LiveControlsAddress) => {
    const key = JSON.stringify([projectId, view, resourceKey(resource)]);
    const existing = channels.get(key);
    if (existing) return existing;
    const created = createChannel(view);
    channels.set(key, created);
    return created;
  };
  return {
    channel,
    show: (address: LiveControlsAddress, events: HostEventPublisher, values: ControlValueMap) =>
      channel(address).show(events, values),
  };
};

const byWorkbench = new WeakMap<WorkbenchCore, ReturnType<typeof createLiveControls>>();

/** Unsaved values that a controls view and its extension's webviews exchange without a round trip to the server. */
export const liveControls = (workbench: WorkbenchCore) => {
  const existing = byWorkbench.get(workbench);
  if (existing) return existing;
  const created = createLiveControls();
  byWorkbench.set(workbench, created);
  return created;
};
