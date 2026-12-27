import { type CommandContext, defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { readExampleState, writeExampleState } from "../example-state";
import { stateChanges } from "../state-changes";
import { examplesChanged } from "../state-events";
import { sampleKilnPlayback } from "./kiln-animation";
import { kilnObjects } from "./kiln-data";
import { type KilnState, keyKilnPosition, kilnObjectState } from "./kiln-edits";
import { kilnPositionAt } from "./kiln-position";

// Two quick edits can overlap. Each reads the scene only after the one before it is saved.
let pending: Promise<unknown> = Promise.resolve();

/** Every native edit goes through here: it saves the changed fields and refreshes all open Kiln views. */
export const editKiln = (ctx: Pick<CommandContext, "storage" | "events">, edit: (state: KilnState) => KilnState) => {
  const saved = pending.then(async () => {
    const state = await readExampleState(ctx.storage, "kiln");
    const changes = stateChanges(state, edit(state));
    if (!changes.length) return;
    await writeExampleState(ctx.storage, "kiln", changes);
    await ctx.events.emit(examplesChanged, { name: "kiln" });
  });
  pending = saved.catch(() => undefined);
  return saved;
};

/** Keys the pose the object has right now, also while the animation plays. */
export const keyCurrentKilnPose = (state: KilnState, objectId: string) => {
  const frame = sampleKilnPlayback(state, Date.now());
  return keyKilnPosition(state, objectId, frame, kilnPositionAt(kilnObjectState(state, objectId), frame));
};

/** Playback saves one start frame and time. Views derive every later frame, so playing writes nothing. */
const playback = {
  first: (state: KilnState) => ({ ...state, frame: 1, playing: false }),
  pause: (state: KilnState) => ({ ...state, frame: sampleKilnPlayback(state, Date.now()), playing: false }),
  play: (state: KilnState) => {
    const now = Date.now();
    return { ...state, frame: sampleKilnPlayback(state, now), playing: true, playbackStartedAt: now };
  },
};
export const controlKilnPlayback = defineCommand({
  id: "kiln.playback",
  title: l10n("commands.kilnPlayback", "Control Kiln playback"),
  cli: { path: ["kiln", "playback"] },
  mutating: true,
  params: {
    action: params.select({
      required: true,
      options: [
        { value: "play", label: "Play" },
        { value: "pause", label: "Pause" },
        { value: "first", label: "First frame" },
      ],
    }),
  },
  async run(ctx, { action }) {
    if (!Object.hasOwn(playback, action)) throw new Error(`Unknown playback action: ${action}`);
    await editKiln(ctx, playback[action as keyof typeof playback]);
    return { action };
  },
});
export const setKilnPositionKey = defineCommand({
  id: "kiln.position.key",
  title: l10n("commands.kilnPositionKey", "Set position key"),
  cli: { path: ["kiln", "key"] },
  mutating: true,
  params: {
    objectId: params.select({
      required: true,
      options: kilnObjects.map(({ id, name }) => ({ value: id, label: name })),
    }),
  },
  async run(ctx, { objectId }) {
    if (!kilnObjects.some(({ id }) => id === objectId)) throw new Error(`Unknown object: ${objectId}`);
    await editKiln(ctx, (state) => keyCurrentKilnPose(state, objectId));
    return { objectId };
  },
});
export const kilnCommands = { "kiln.playback": controlKilnPlayback, "kiln.position.key": setKilnPositionKey };
