import { type ControlValueMap, createWebviewClient, type GuestHost } from "@pstdio/sdk/extensions";
import { findMarmaladeControl, marmaladePropertyValues } from "./marmalade-property-values";
import { marmaladeStore } from "./marmalade-store";

const properties = { kind: "view", id: "marmalade-properties" } as const;
// Long enough for the saved document to arrive, so the canvas never shows the old value in between.
const settleMs = 1000;

/** The native Properties panel and the canvas follow each other during a drag, before anything is saved. */
export const linkMarmaladeProperties = (host: GuestHost) => {
  let settling: ReturnType<typeof setTimeout> | undefined;
  const follow = (edits: ControlValueMap) => {
    const { state } = marmaladeStore.getSnapshot();
    return Object.entries(edits).flatMap(([id, value]) => {
      const control = findMarmaladeControl(state, id);
      // Buttons act once, on release. Everything else sets a value, so showing it twice changes nothing.
      return !control || control.param.type === "actions" ? [] : [control.edit(value)];
    });
  };
  const live = createWebviewClient(host).controls.live(properties, (edits) => {
    clearTimeout(settling);
    if (!Object.keys(edits).length) {
      settling = setTimeout(() => void marmaladeStore.unfollow(), settleMs);
      return;
    }
    try {
      void marmaladeStore.follow(follow(edits));
    } catch {
      // The panel reports a value it cannot save. Until then the canvas keeps the last good one.
    }
  });
  const show = () => {
    const { state, ready } = marmaladeStore.getSnapshot();
    if (ready) live.show(marmaladePropertyValues(state, state.selectedIds));
  };
  const stop = marmaladeStore.subscribe(show);
  show();
  return () => {
    clearTimeout(settling);
    stop();
    live.close();
  };
};
