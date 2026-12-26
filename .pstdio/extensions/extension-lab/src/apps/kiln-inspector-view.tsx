import { l10n } from "@pstdio/sdk/extensions";
import { composeView, defineComponentView } from "@pstdio/sdk/extensions/components";
import { readExampleState } from "../example-state";
import { examplesChanged } from "../state-events";
import { kilnFrameCount, sampleKilnPlayback } from "./kiln-animation";
import { editKiln, keyCurrentKilnPose } from "./kiln-commands";
import type { KilnVector } from "./kiln-data";
import { colorKilnObject, keyKilnPosition, kilnObjectState, selectedKilnObject, withKilnObject } from "./kiln-edits";
import { kilnPositionAt } from "./kiln-position";

const inspectorLayout = composeView("controls", ({ notice, actions, fields, footer }) => (
  <>
    {notice}
    {actions}
    {fields}
    {footer}
  </>
));

const axes = ["X", "Y", "Z"] as const;
// The ID names the object, so an edit that arrives after the selection moved still reaches the right one.
const separator = "|";

/** Three fields for one vector, saved as `position.0`, `position.1` and `position.2`. */
const vectorFields = (controlId: (property: string) => string, property: string, label: string, step: number) =>
  axes.map((axis, index) => ({
    id: controlId(`${property}.${index}`),
    type: "number" as const,
    name: index === 0 ? `${label} ${axis}` : axis,
    defaultValue: 0,
    step,
  }));

export const kilnInspectorView = defineComponentView({
  id: "kiln-inspector",
  title: l10n("views.kilnInspector", "Properties"),
  presentation: inspectorLayout,
  source: {
    density: "compact",
    refreshEvents: [examplesChanged],
    async query(ctx, { renderer }) {
      const state = await readExampleState(ctx.storage, "kiln");
      const { id, name } = selectedKilnObject(renderer.pageParams?.selection);
      const object = kilnObjectState(state, id);
      const frame = sampleKilnPlayback(state, Date.now());
      const controlId = (property: string) => `${id}${separator}${property}`;
      const vectors = { position: kilnPositionAt(object, frame), rotation: object.rotation, scale: object.scale };
      return {
        groups: [
          {
            id: "transform",
            title: name,
            // The panel reads the scene when something is saved, and playback saves nothing.
            description: state.playing ? "Pause to see the current position" : `Frame ${frame} of ${kilnFrameCount}`,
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
        values: {
          ...Object.fromEntries(
            Object.entries(vectors).flatMap(([property, vector]) =>
              vector.map((value, index) => [controlId(`${property}.${index}`), Number(value.toFixed(2))]),
            ),
          ),
          [controlId("color")]: object.color,
          [controlId("roughness")]: object.roughness,
          [controlId("metalness")]: object.metalness,
        },
      };
    },
    async onValueChange(ctx, { controlId, value }) {
      const [objectId = "", field = ""] = controlId.split(separator);
      const [property, axis] = field.split(".");
      await editKiln(ctx, (state) => {
        if (property === "key") return keyCurrentKilnPose(state, objectId);
        if (property === "color") return colorKilnObject(state, objectId, String(value));
        if (typeof value !== "number") throw new Error("This property is no longer available");
        if (property === "roughness" || property === "metalness")
          return withKilnObject(state, objectId, { [property]: value });
        const object = kilnObjectState(state, objectId);
        const replace = (vector: KilnVector) =>
          vector.map((old, index) => (index === Number(axis) ? value : old)) as KilnVector;
        if (property === "rotation" || property === "scale")
          return withKilnObject(state, objectId, { [property]: replace(object[property]) });
        if (property !== "position") throw new Error("This property is no longer available");
        const frame = sampleKilnPlayback(state, Date.now());
        return keyKilnPosition(state, objectId, frame, replace(kilnPositionAt(object, frame)));
      });
    },
  },
});
