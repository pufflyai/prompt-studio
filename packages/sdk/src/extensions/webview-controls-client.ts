import type { ControlValueMap, ViewRef, WebviewControlsLiveEvent } from "pst-api-contracts/extension-kernel";
import { contributionRefId } from "./contribution-reference";
import type { GuestHost } from "./guest-host";

export interface WebviewLiveControls {
  /** Shows these values in the controls view, on top of the saved ones, by control ID. */
  show(values: ControlValueMap): void;
  close(): void;
}

export interface WebviewControlsClient {
  /**
   * Keeps this view and one of the extension's controls views in step while something changes, before it is saved.
   * `onEdits` receives every value someone is changing there, and an empty map once those are saved.
   * Saving stays with the controls view's `onValueChange` and with this view's own commands.
   */
  live(view: ViewRef, onEdits: (edits: ControlValueMap) => void): WebviewLiveControls;
}

export const createWebviewControlsClient = (host: GuestHost, extensionId: string): WebviewControlsClient => ({
  live(ref, onEdits) {
    const view = contributionRefId(ref, extensionId);
    let shown: string | undefined;
    let next: ControlValueMap | undefined;
    let sending = false;
    let open = true;
    const stop = host.onEvent("controls.live", (payload) => {
      const event = payload as WebviewControlsLiveEvent;
      if (event.view === view) onEdits(event.edits);
    });
    // One call at a time: a slow host skips to the newest values and never falls behind.
    const send = async () => {
      sending = true;
      while (next) {
        const values = next;
        next = undefined;
        try {
          await host.call("controls.live", { view, values });
        } catch {
          // The controls view still shows what is saved. The same values can be sent again.
          if (!next) shown = undefined;
        }
      }
      sending = false;
    };
    const show = (values: ControlValueMap) => {
      const key = JSON.stringify(values);
      if (!open || key === shown) return;
      shown = key;
      next = values;
      if (!sending) void send();
    };
    // The host sends edits to the views that joined. One that only listens joins without values.
    queueMicrotask(() => shown === undefined && show({}));
    return {
      show,
      close() {
        if (!open) return;
        show({});
        open = false;
        stop();
      },
    };
  },
});
