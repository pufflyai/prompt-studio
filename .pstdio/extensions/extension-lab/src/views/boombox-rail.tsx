import { BoomboxRail } from "../apps/boombox-navigation";
import { boomboxStore } from "../apps/boombox-state";
import { createExampleView } from "../create-view";
export default createExampleView(BoomboxRail, boomboxStore, "bg");
