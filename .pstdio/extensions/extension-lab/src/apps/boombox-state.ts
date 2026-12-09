import { createExampleStore } from "../example-store";
import { exampleDefaults } from "../state-defaults";
import type { ExampleHost } from "../view-context";
import { boomboxTracks } from "./boombox-data";

export const boomboxStore = createExampleStore("boombox", exampleDefaults.boombox);
export const advanceBoombox = async (host: ExampleHost, currentId: string) => {
  const state = boomboxStore.getState();
  const current = boomboxTracks.findIndex((track) => track.id === currentId);
  const id = state.queueIds[0] ?? boomboxTracks[(current + 1) % boomboxTracks.length].id;
  await boomboxStore.setState({ queueIds: state.queueIds.slice(1), playbackStartedAt: Date.now() });
  await host.page.updateParams({ selection: id });
};
