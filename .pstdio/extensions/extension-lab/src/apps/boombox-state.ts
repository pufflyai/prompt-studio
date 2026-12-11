import { createExampleStore } from "../example-store";
import { exampleDefaults } from "../state-defaults";
import type { ExampleHost } from "../view-context";
import { boomboxTracks } from "./boombox-data";

export const boomboxStore = createExampleStore("boombox", exampleDefaults.boombox);
// Older saved states used library destinations; everything except Liked songs shows the playlist.
export const isLikedFilter = (filter: string) => filter === "Liked songs";
export const playBoombox = async (host: ExampleHost, id: string) => {
  await boomboxStore.setState({ playing: true, playbackStartedAt: Date.now() });
  await host.page.updateParams({ selection: id });
};
export const nextBoomboxId = (currentId: string) => {
  const state = boomboxStore.getState();
  const current = boomboxTracks.findIndex((track) => track.id === currentId);
  return state.queueIds[0] ?? boomboxTracks[(current + 1) % boomboxTracks.length].id;
};
export const advanceBoombox = async (host: ExampleHost, currentId: string) => {
  const state = boomboxStore.getState();
  const id = nextBoomboxId(currentId);
  await boomboxStore.setState({ queueIds: state.queueIds.slice(1), playbackStartedAt: Date.now() });
  await host.page.updateParams({ selection: id });
};
