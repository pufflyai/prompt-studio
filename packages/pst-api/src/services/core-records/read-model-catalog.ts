import type { RecordReadModelBundle } from "pstdio-api-contracts/extension-kernel";
import { historySessionModel } from "./history/session-model";
import { historyWorkspaceModel } from "./history/workspace-model";

const freeze = <T>(value: T): T => {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) freeze(child);
  }
  return value;
};

/** Complete immutable application Core source, shared by every Core model capture. */
export const coreReadModelCatalog: readonly RecordReadModelBundle[] = freeze([
  historyWorkspaceModel,
  historySessionModel,
]);
