import type { EndpointApp } from "../../../test-utils/test-with-app";
import { createRecordsResourcesApi } from "./records-resources";
import { createResourcesApi } from "./resources";

// Under Records the host must save the initial item and its public identity together.
export const allocationApi = (app: EndpointApp, input: { projectId: string; extensionId: string }) => {
  const { deps } = app;
  if (deps.extensionApiMode.storage === "legacy") return createResourcesApi(deps, input);
  const api = createRecordsResourcesApi(deps, input, { write: async () => {} });
  const owner = { projectId: input.projectId, ownerId: input.extensionId };
  const service = deps.recordsService!;
  const declare = () => service.registerKinds({ ...owner, kinds: { entry: {} } });
  const initial = (idPrefix?: string) => ({ idPrefix, record: { kind: "entry", value: { title: "New entry" } } });
  return {
    ...api,
    async allocate({ kind, idPrefix }: { kind: string; idPrefix?: string }) {
      await declare();
      return api.allocate({ kind, operationId: crypto.randomUUID(), ...initial(idPrefix) });
    },
    async allocateMany({ kind, idPrefix, count }: { kind: string; idPrefix?: string; count: number }) {
      await declare();
      return api.allocateMany({
        kind,
        operationId: crypto.randomUUID(),
        records: Array.from({ length: count }, () => initial(idPrefix)),
      });
    },
  };
};
