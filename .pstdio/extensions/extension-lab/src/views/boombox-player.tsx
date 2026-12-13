import { boomboxStore } from "../apps/boombox-state";
import { BoomboxTransport } from "../apps/boombox-transport";
import { createExampleView, viewBackgrounds } from "../create-view";
import type { ExampleViewInput } from "../view-context";

const View = (props: { input: ExampleViewInput }) => <BoomboxTransport host={props.input.host} />;
export default createExampleView(View, boomboxStore, viewBackgrounds.editor);
