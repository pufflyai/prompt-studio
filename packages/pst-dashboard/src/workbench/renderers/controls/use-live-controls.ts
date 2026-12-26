import type { ControlValue, ControlValueMap } from "@pstdio/sdk/extensions";
import { useEffect, useRef, useSyncExternalStore } from "react";
import type { RegisteredControlsRendererContribution, ResourceRef, WorkbenchCore } from "../../model";
import { withoutKey } from "./control-draft";
import { liveControls } from "./live-controls";

/** Joins a controls view to the webviews that draw the same thing. */
export const useLiveControls = (
  workbench: WorkbenchCore,
  contribution: RegisteredControlsRendererContribution,
  resource: ResourceRef | undefined,
) => {
  const channel = liveControls(workbench).channel({
    projectId: contribution.queryScope?.projectId,
    view: contribution.id,
    resource,
  });
  const shown = useSyncExternalStore(channel.subscribe, channel.getShown, channel.getShown);
  const editing = useSyncExternalStore(channel.subscribe, channel.getEdits, channel.getEdits);
  const edits = useRef<ControlValueMap>({});
  useEffect(
    () => () => {
      edits.current = {};
      channel.edit(edits, {});
    },
    [channel],
  );
  return {
    /** The saved values with what the webviews show now. A control someone is changing keeps their value. */
    merge: (values: ControlValueMap, changed: Record<string, number>): ControlValueMap => ({
      ...values,
      ...Object.fromEntries(
        Object.entries(shown).filter(([id]) => id in values && !(id in changed) && !(id in editing)),
      ),
    }),
    edit(id: string, value: ControlValue) {
      edits.current = { ...edits.current, [id]: value };
      channel.edit(edits, edits.current);
    },
    finish(id: string) {
      if (!(id in edits.current)) return;
      edits.current = withoutKey(edits.current, id);
      channel.edit(edits, edits.current);
    },
  };
};
