import type { ControlValue, ControlValueMap } from "@pstdio/sdk/extensions";
import { kilnFrameCount } from "./kiln-animation";
import type { KilnVector } from "./kiln-data";
import { colorKilnObject, type KilnState, keyKilnPosition, kilnObjectState, withKilnObject } from "./kiln-edits";
import { kilnPositionAt } from "./kiln-position";

// The ID names the object, so an edit that arrives after the selection moved still reaches the right one.
const separator = "|";
export const kilnControlId = (objectId: string, property: string) => `${objectId}${separator}${property}`;

/** What the inspector's fields show for one object at one frame. */
export const kilnInspectorValues = (state: KilnState, objectId: string, frame: number): ControlValueMap => {
  const object = kilnObjectState(state, objectId);
  const vectors = { position: kilnPositionAt(object, frame), rotation: object.rotation, scale: object.scale };
  return {
    ...Object.fromEntries(
      Object.entries(vectors).flatMap(([property, vector]) =>
        vector.map((value, index) => [kilnControlId(objectId, `${property}.${index}`), Number(value.toFixed(2))]),
      ),
    ),
    [kilnControlId(objectId, "color")]: object.color,
    [kilnControlId(objectId, "roughness")]: object.roughness,
    [kilnControlId(objectId, "metalness")]: object.metalness,
    [kilnControlId(objectId, "frame")]: frame,
  };
};

/** Applies one inspector field to the scene. Moving an object keys its position at `frame`. */
export const editKilnValue = (state: KilnState, controlId: string, value: ControlValue, frame: number): KilnState => {
  const [objectId = "", field = ""] = controlId.split(separator);
  const [property, axis] = field.split(".");
  if (property === "color") return colorKilnObject(state, objectId, String(value));
  if (typeof value !== "number") throw new Error("This property is no longer available");
  if (property === "frame") {
    const next = Math.min(kilnFrameCount, Math.max(1, Math.round(value)));
    return { ...state, frame: next, playing: false };
  }
  if (property === "roughness" || property === "metalness")
    return withKilnObject(state, objectId, { [property]: value });
  const object = kilnObjectState(state, objectId);
  const replace = (vector: KilnVector) =>
    vector.map((old, index) => (index === Number(axis) ? value : old)) as KilnVector;
  if (property === "rotation" || property === "scale")
    return withKilnObject(state, objectId, { [property]: replace(object[property]) });
  if (property !== "position") throw new Error("This property is no longer available");
  return keyKilnPosition(state, objectId, frame, replace(kilnPositionAt(object, frame)));
};
