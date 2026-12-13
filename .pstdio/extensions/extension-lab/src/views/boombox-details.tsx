import { SongDetails } from "../apps/boombox-details";
import { boomboxStore } from "../apps/boombox-state";
import { createExampleView, viewBackgrounds } from "../create-view";
import type { ExampleViewInput } from "../view-context";

const View = (props: { input: ExampleViewInput }) => <SongDetails host={props.input.host} />;
export default createExampleView(View, boomboxStore, viewBackgrounds.editor);
