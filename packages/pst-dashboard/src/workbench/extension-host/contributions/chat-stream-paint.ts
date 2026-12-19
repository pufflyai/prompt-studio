import { createWorkbenchStore } from "../../model/shared/store/workbench-store";
import { runWorkbenchEffect } from "../../model/shared/workbench-effect";

// Every patch updates the model in order. Views can skip intermediate transcripts before
// paint. Composer-only text updates do not wake the transcript or flush its queued frame.
export const createChatProjection = <State extends object>(
  initialState: State,
  sameView: (previous: State, next: State) => boolean,
) => {
  const store = createWorkbenchStore({ name: "workbench.chat", initialState });
  const views = new Set<() => void>();
  let pendingView = false;
  let immediate = false;
  let frame: number | undefined;
  const paint = () => {
    frame = undefined;
    for (const notify of views) runWorkbenchEffect("chat view subscriber", notify);
  };
  const cancel = () => {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
  };
  store.subscribe(() => {
    const transcriptOnly = !immediate;
    const changed = pendingView;
    pendingView = false;
    immediate = false;
    if (!changed || !views.size) return;
    if (transcriptOnly && typeof requestAnimationFrame === "function") {
      frame ??= requestAnimationFrame(paint);
      return;
    }
    cancel();
    paint();
  });
  return {
    subscriptions: {
      subscribe: store.subscribe,
      subscribeToView(notify: () => void) {
        views.add(notify);
        return () => {
          views.delete(notify);
          if (!views.size) cancel();
        };
      },
    },
    publish(snapshot: State, transcriptOnly = false) {
      const changed = !sameView(store.getState(), snapshot);
      pendingView ||= changed;
      // A later patch in the same workbench batch must not defer an earlier control change.
      immediate ||= changed && !transcriptOnly;
      store.setState(snapshot, true, "projectChat");
    },
    retire(snapshot: State) {
      pendingView = true;
      immediate = true;
      store.setState(snapshot, true, "retireChat");
    },
    dispose() {
      cancel();
      views.clear();
      store.dispose();
    },
  };
};
