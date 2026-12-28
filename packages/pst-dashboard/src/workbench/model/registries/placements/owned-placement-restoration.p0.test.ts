import { expect, test } from "bun:test";
import { resourceKey } from "@pstdio/sdk/extensions";
import { createOwnedPlacementState } from "./owned-placement-lifecycle";
import { restoreOwnedPlacementState } from "./owned-placement-restoration";

const restore = (instanceKey: string, tabRetention: "persistent" | "preview") =>
  restoreOwnedPlacementState({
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
    saved: [
      {
        widgetId: "parcel",
        contributionId: "parcel",
        placementIdentity: { kind: "mode", modeId: "project", placementId: "parcel", instanceKey },
        resource: { type: "parcel", id: "blue" },
        tabRetention,
        pinned: tabRetention === "persistent",
      },
    ],
    owns: (identity) => identity.kind === "mode",
  }).resourceInstances.get("parcel");

test("a tab is restored as pinned or as a preview", () => {
  expect(restore("blue", "persistent")).toMatchObject([{ instanceKey: "blue", open: "pin" }]);
  expect(restore("blue", "preview")).toMatchObject([{ instanceKey: "blue", open: "preview" }]);
});

test("the item of a panel that kept to one item is restored as a preview", () => {
  const instanceKey = resourceKey({ type: "parcel", id: "blue" });
  expect(restore("single", "persistent")).toMatchObject([{ instanceKey, open: "preview" }]);
});
