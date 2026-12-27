import type { ControlValueMap } from "@pstdio/sdk/extensions";
import type { MarmaladeState } from "./marmalade.types";
import { marmaladeControls } from "./marmalade-controls";

// An ID names the layers it was shown for, so an edit that arrives after the selection moved still reaches them.
const separator = "|";
export const marmaladeControlId = (ids: string[], property: string) => `${ids.join(",")}${separator}${property}`;

/** What the Properties fields show for these layers. */
export const marmaladePropertyValues = (state: MarmaladeState, ids: string[]): ControlValueMap =>
  Object.fromEntries(
    marmaladeControls(state, ids).flatMap(({ controls }) =>
      controls.flatMap(({ param, value }) =>
        value === undefined ? [] : [[marmaladeControlId(ids, param.id), value] as const],
      ),
    ),
  );

export const findMarmaladeControl = (state: MarmaladeState, controlId: string) => {
  const end = controlId.lastIndexOf(separator);
  const ids = controlId.slice(0, end).split(",").filter(Boolean);
  return marmaladeControls(state, ids)
    .flatMap((group) => group.controls)
    .find(({ param }) => param.id === controlId.slice(end + 1));
};
