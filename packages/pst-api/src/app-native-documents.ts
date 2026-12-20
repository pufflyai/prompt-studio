import { hostname } from "node:os";
import type { RouteDeps } from "./features/deps";
import type { LegacyStorage } from "./features/legacy-storage";
import type { createAppAccount } from "./services/account/app-account";
import { createNativeDocumentService } from "./services/native-documents/documents";
import { loadNativeMarkdownFile, saveNativeMarkdownFile } from "./services/native-documents/file-source";
import { resolveNativeTextAccess } from "./services/native-documents/source-access";
import { initializeNativeSource } from "./services/native-documents/source-binding";
import type { createProjectWork } from "./services/project-work";
import { createTextEditingService } from "./services/text-editing/service";

const nativePresenceIdentity = async (account: ReturnType<typeof createAppAccount>["accountService"]) => {
  const { login } = await account.status();
  return { label: (login?.email ?? "Local editor").slice(0, 64), deviceName: hostname().slice(0, 64) };
};

export const createAppNativeDocuments = (
  deviceId: string,
  account: ReturnType<typeof createAppAccount>["accountService"],
  getDeps: () => RouteDeps,
  storage: LegacyStorage,
  catalog: RouteDeps["extensionRuntimeCatalog"],
  projectWork: ReturnType<typeof createProjectWork>,
) => {
  const nativeDocuments = createNativeDocumentService({
    deviceId,
    projectWork,
    presenceIdentity: () => nativePresenceIdentity(account),
    catalog,
    storage,
    load: (input) => loadNativeMarkdownFile(getDeps(), input),
    access: (input) => resolveNativeTextAccess(getDeps(), input),
    initialize: (loaded) => initializeNativeSource(getDeps(), loaded),
    save: (input) => saveNativeMarkdownFile(getDeps(), input),
  });
  return {
    nativeDocuments,
    textEditing: createTextEditingService({
      documents: nativeDocuments,
      access: (input) => resolveNativeTextAccess(getDeps(), input),
      catalog,
    }),
  };
};
