import { WorkspaceNav } from "../apps/zipline-navigation";
import { ziplineStore } from "../apps/zipline-state";
import { createExampleView, viewBackgrounds } from "../create-view";
export default createExampleView(WorkspaceNav, ziplineStore, viewBackgrounds.sidenav);
