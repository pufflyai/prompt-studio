import { ReadingPane } from "../apps/pigeon";
import { pigeonStore } from "../apps/pigeon-state";
import { createExampleView } from "../create-view";
export default createExampleView(ReadingPane, pigeonStore, "bg");
