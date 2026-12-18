import { useSyncExternalStore } from "react";
import type { WorkbenchCore } from "../../model";
import { operationAuthorityKey } from "../../model/registries/mutations/operations";
import { getWorkbenchQueries } from "../../model/workbench-queries";

export const useOperationAuthority = (workbench: WorkbenchCore) => {
  const queries = getWorkbenchQueries(workbench);
  const getKey = () => operationAuthorityKey(queries.getScope());
  return useSyncExternalStore(queries.subscribeScopeRetirement, getKey, getKey);
};
