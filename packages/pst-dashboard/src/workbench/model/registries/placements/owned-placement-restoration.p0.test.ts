import { expect, test } from "bun:test";
import { createOwnedPlacementState } from "./owned-placement-lifecycle";
import { restoreOwnedPlacementState } from "./owned-placement-restoration";

test("only tabs that a person pinned are restored as pinned", () => {
  const saved = (["persistent", "preview", undefined] as const).map((tabRetention, index) => ({
    widgetId: `parcel-${index}`,
    contributionId: "parcel",
    placementIdentity: { kind: "mode", modeId: "project", placementId: "parcel", instanceKey: `${index}` } as const,
    resource: { type: "parcel", id: `${index}` },
    tabRetention,
  }));
  const state = restoreOwnedPlacementState({
    state: createOwnedPlacementState(),
    declarations: [
      {
        id: "parcel",
        item: {
          kind: "binding",
          binding: { kinds: [{ kind: "resource-kind", id: "parcel" }], view: { kind: "view", id: "parcel" } },
        },
      },
    ],
    saved,
    owns: (identity) => identity.kind === "mode",
  });
  expect(state.resourceInstances.get("parcel")?.map(({ open }) => open)).toEqual(["pin", "preview", "preview"]);
});
