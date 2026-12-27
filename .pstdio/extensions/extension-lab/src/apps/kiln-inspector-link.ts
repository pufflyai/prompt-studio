import { type ControlValueMap, createWebviewClient } from "@pstdio/sdk/extensions";
import { type ExampleHost, pageSelection } from "../view-context";
import { selectedKilnObject } from "./kiln-edits";
import { editKilnValue, kilnInspectorValues } from "./kiln-inspector-values";
import { kilnStore } from "./kiln-state";

const inspector = { kind: "view", id: "kiln-inspector" } as const;

/** The native inspector and the scene follow each other during a drag and during playback, before anything is saved. */
export const linkKilnInspector = (host: ExampleHost) => {
  let edits: ControlValueMap = {};
  const live = createWebviewClient(host.bridge).controls.live(inspector, (next) => {
    edits = next;
    const changes = Object.entries(next).filter(([id]) => !id.endsWith("|key"));
    if (!changes.length) return void settle();
    const { frame } = kilnStore.getState();
    try {
      kilnStore.preview((state) =>
        changes.reduce((scene, [id, value]) => editKilnValue(scene, id, value, frame), state),
      );
    } catch {
      // The inspector reports a value it cannot save. Until then the scene keeps the last good one.
    }
  });
  // The panel saved the edit, so the scene reads it before it lets go of the preview.
  const settle = async () => {
    await kilnStore.refresh();
    if (!Object.keys(edits).length) await kilnStore.cancelPreview();
  };
  const show = () => {
    const state = kilnStore.getState();
    live.show(kilnInspectorValues(state, selectedKilnObject(pageSelection(host)).id, state.frame));
  };
  const stopStore = kilnStore.subscribe(show);
  const stopPage = host.page.subscribe(show);
  show();
  return () => {
    stopStore();
    stopPage();
    live.close();
  };
};
