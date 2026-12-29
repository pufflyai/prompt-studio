import { defineView, l10n } from "@pstdio/sdk/extensions";
import { Controls } from "@pstdio/sdk/extensions/components";
import { readExampleState } from "../example-state";
import { examplesChanged } from "../state-events";
import { kilnFrameCount, sampleKilnPlayback } from "./kiln-animation";
import { editKiln, keyCurrentKilnPose } from "./kiln-commands";
import { kilnObjectState, selectedKilnObject } from "./kiln-edits";
import { editKilnValue, kilnControlId, kilnInspectorValues } from "./kiln-inspector-values";

const axes = ["X", "Y", "Z"] as const;

/** Three fields for one vector, saved as `position.0`, `position.1` and `position.2`. */
const vectorFields = (controlId: (property: string) => string, property: string, label: string, step: number) =>
  axes.map((axis, index) => ({
    id: controlId(`${property}.${index}`),
    type: "number" as const,
    name: index === 0 ? `${label} ${axis}` : axis,
    defaultValue: 0,
    step,
  }));

export const kilnInspectorView = defineView({
  id: "kiln-inspector",
  title: l10n("views.kilnInspector", "Properties"),
  body: {
    kind: "composed",
    render: () => (
      <Controls
        density="compact"
        refreshEvents={[examplesChanged]}
        query={async (ctx, { renderer }) => {
          const state = await readExampleState(ctx.storage, "kiln");
          const { id, name } = selectedKilnObject(renderer.pageParams?.selection);
          const object = kilnObjectState(state, id);
          const frame = sampleKilnPlayback(state, Date.now());
          const controlId = (property: string) => kilnControlId(id, property);
          return {
            groups: [
              {
                id: "transform",
                title: name,
                collapsible: true,
                params: [
                  ...vectorFields(controlId, "position", "Location", 0.1),
                  ...vectorFields(controlId, "rotation", "Rotation", 5),
                  ...vectorFields(controlId, "scale", "Scale", 0.1),
                ],
              },
              {
                id: "material",
                title: "Material",
                collapsible: true,
                params: [
                  { id: controlId("color"), type: "color", name: "Base color", defaultValue: object.color },
                  ...(["roughness", "metalness"] as const).map((property) => ({
                    id: controlId(property),
                    type: "number" as const,
                    name: property === "roughness" ? "Roughness" : "Metallic",
                    defaultValue: object[property],
                    min: 0,
                    max: 1,
                    step: 0.01,
                  })),
                ],
              },
              {
                id: "animation",
                title: "Animation",
                collapsible: true,
                params: [
                  {
                    id: controlId("frame"),
                    type: "number",
                    name: "Frame",
                    defaultValue: 1,
                    min: 1,
                    max: kilnFrameCount,
                    step: 1,
                  },
                  {
                    id: controlId("keys"),
                    type: "readOnly",
                    name: "Keyframes",
                    value: String(object.positionKeys.length + 1),
                  },
                  {
                    id: controlId("key"),
                    type: "actions",
                    name: "Position",
                    options: [{ id: "key", name: "Set key" }],
                  },
                ],
              },
            ],
            values: kilnInspectorValues(state, id, frame),
          };
        }}
        onValueChange={async (ctx, { controlId, value }) => {
          await editKiln(ctx, (state) => {
            const [objectId] = controlId.split("|");
            if (controlId === kilnControlId(objectId, "key")) return keyCurrentKilnPose(state, objectId);
            return editKilnValue(state, controlId, value, sampleKilnPlayback(state, Date.now()));
          });
        }}
      />
    ),
  },
});
