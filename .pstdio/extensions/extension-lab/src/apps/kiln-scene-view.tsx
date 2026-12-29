import { defineView, l10n } from "@pstdio/sdk/extensions";
import { Tree } from "@pstdio/sdk/extensions/components";
import { readExampleState } from "../example-state";
import { examplesChanged } from "../state-events";
import { setKilnPositionKey } from "./kiln-commands";
import { kilnObjects } from "./kiln-data";
import { kilnObjectState, selectedKilnObject } from "./kiln-edits";

const kilnPage = { kind: "page", id: "kiln" } as const;

/** Rows open the page with their object selected. The viewport and Inspector follow the same page parameter. */
export const kilnSceneView = defineView({
  id: "kiln-scene",
  title: l10n("views.kilnScene", "Scene"),
  body: {
    kind: "composed",
    render: () => (
      <Tree
        refreshEvents={[examplesChanged]}
        body={async (ctx, { renderer }) => {
          const state = await readExampleState(ctx.storage, "kiln");
          const selected = selectedKilnObject(renderer.pageParams?.selection);
          return [
            {
              id: "objects",
              label: "Still life.scene",
              collapsible: false,
              nodes: kilnObjects.map((object) => {
                const keys = kilnObjectState(state, object.id).positionKeys.length;
                return {
                  id: object.id,
                  label: object.name,
                  icon: object.icon,
                  selected: object === selected,
                  tags: keys ? [{ id: "keys", label: keys === 1 ? "1 key" : `${keys} keys` }] : [],
                  target: { kind: "page" as const, page: kilnPage, params: { selection: object.id } },
                  contextMenuActions: [
                    {
                      id: "key",
                      label: "Set position key",
                      icon: "diamond",
                      command: setKilnPositionKey.ref,
                      params: { objectId: object.id },
                    },
                  ],
                };
              }),
            },
          ];
        }}
      />
    ),
  },
});
