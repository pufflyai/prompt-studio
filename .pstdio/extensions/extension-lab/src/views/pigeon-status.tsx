import { PigeonStatus } from "../apps/pigeon-navigation";
import { pigeonStore } from "../apps/pigeon-state";
import { createExampleView, viewBackgrounds } from "../create-view";
export default createExampleView(PigeonStatus, pigeonStore, viewBackgrounds.status);
