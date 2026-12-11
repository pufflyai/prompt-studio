import { createExampleStore } from "../example-store";
import { exampleDefaults } from "../state-defaults";

export const ziplineStore = createExampleStore("zipline", exampleDefaults.zipline);
export { allZiplineIssues } from "./zipline-issues";
