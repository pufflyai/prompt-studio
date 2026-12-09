import { ZiplineDashboard } from "../apps/zipline-dashboard";
import { ziplineStore } from "../apps/zipline-state";
import { createExampleView } from "../create-view";
export default createExampleView(ZiplineDashboard, ziplineStore);
