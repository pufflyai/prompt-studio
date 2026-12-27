import { exampleDefaults } from "../state-defaults";
import { kilnFrameCount } from "./kiln-animation";
import { type KilnObjectValues, type KilnVector, kilnObjects } from "./kiln-data";

export type KilnState = typeof exampleDefaults.kiln;

/** An object saved before it had a rotation, a scale or a material takes the missing values from the sample. */
export const kilnObjectState = (state: KilnState, id: string): KilnObjectValues => ({
  ...exampleDefaults.kiln.objects[id],
  ...state.objects[id],
});

/** The page's `selection` parameter names the selected object. The first one is selected until it does. */
export const selectedKilnObject = (selection: unknown) =>
  kilnObjects.find((object) => object.id === selection) ?? kilnObjects[0];

export const withKilnObject = (state: KilnState, objectId: string, changes: Partial<KilnObjectValues>): KilnState => ({
  ...state,
  objects: { ...state.objects, [objectId]: { ...kilnObjectState(state, objectId), ...changes } },
});

/** Moves the object on the first frame, or keys its position at a later one, as the showcase does. */
export const keyKilnPosition = (state: KilnState, objectId: string, frame: number, position: KilnVector): KilnState => {
  const paused = { ...state, frame, playing: false };
  if (frame === 1) return withKilnObject(paused, objectId, { position });
  const others = kilnObjectState(state, objectId).positionKeys.filter((key) => key.frame !== frame);
  return withKilnObject(paused, objectId, {
    positionKeys: [...others, { frame, position }].sort((a, b) => a.frame - b.frame),
  });
};

export const colorKilnObject = (state: KilnState, objectId: string, color: string): KilnState => {
  const hex = color.toLowerCase();
  if (!/^#[0-9a-f]{6}$/.test(hex)) throw new Error("Enter a color with six digits, such as #e5bc9b");
  return withKilnObject(state, objectId, { color: hex });
};

export const setKilnPositionKeys = (
  state: KilnState,
  objectId: string,
  positionKeys: KilnState["objects"][string]["positionKeys"],
) =>
  withKilnObject(state, objectId, {
    positionKeys: positionKeys.filter(({ frame }) => frame > 1 && frame <= kilnFrameCount),
  });
