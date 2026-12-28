import { isPreparationHost } from "pst-extensions/preparation-client";
import { runExtensionPreparation } from "./extension-preparation";
import { listExtensionSourcesInWorker } from "./extension-source-list";

export const listExtensionSources = async (root: string) =>
  isPreparationHost
    ? runExtensionPreparation<ReturnType<typeof listExtensionSourcesInWorker>>("source.list", { root })
    : listExtensionSourcesInWorker({ root });
