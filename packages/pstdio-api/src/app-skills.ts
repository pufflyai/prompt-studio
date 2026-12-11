import type { ExtensionApiMode } from "pstdio-api-contracts/extension-host";
import { createRecordsSkillService } from "./services/records-skills/catalog";
import type { RecordsSkillsInput } from "./services/records-skills/types";
import { createSkillService, type SkillServiceDeps } from "./services/skill-service";

/** Provider selection is explicit; a missing Records catalog never opens legacy skill tables. */
export const createAppSkillService = (input: {
  extensionApiMode: ExtensionApiMode;
  legacy?: SkillServiceDeps;
  records?: RecordsSkillsInput;
}) => {
  if (input.extensionApiMode.storage === "records") {
    if (!input.records) throw new Error("Records skill catalog dependencies are required for this app provider");
    return createRecordsSkillService(input.records);
  }
  if (!input.legacy) throw new Error("Legacy skill catalog dependencies are required for this app provider");
  return createSkillService(input.legacy);
};
