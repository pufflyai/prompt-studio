import { ReleaseBoard } from "../apps/zipline-board";
import { ziplineStore } from "../apps/zipline-state";
import { createExampleView } from "../create-view";
export default createExampleView(ReleaseBoard, ziplineStore, "bg");
