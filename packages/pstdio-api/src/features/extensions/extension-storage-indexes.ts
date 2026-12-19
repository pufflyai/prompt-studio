import { resolveCollectionIndexes } from "pstdio-api-contracts";
import type { createExtensionStorageDBService } from "pstdio-db";
import type { ExtensionRuntime } from "pstdio-extensions";
import { activityStorageOwner, resourceActivityIndexes } from "../activity/resource-activity-store";

export type ExtensionStorageIndexService = Pick<ReturnType<typeof createExtensionStorageDBService>, "installIndexes">;

import { runtimeIndexSignature } from "./project-runtime-preparation";
import type { ProjectState } from "./project-runtime-state";

const hasResourceActivity = (runtime?: ExtensionRuntime) =>
  runtime?.resourceKinds.some(({ contribution }) => Object.values(contribution.activity ?? {}).some(Boolean)) ?? false;

/** Register query definitions before exposing commands, including after receiving a migration version. */
export const installExtensionStorageIndexes = async (
  service: ExtensionStorageIndexService | undefined,
  projectId: string,
  runtime: ExtensionRuntime | undefined,
  validate: () => void = () => {},
  replaced?: ExtensionRuntime,
) => {
  if (!service) {
    if (runtime?.extensions.some((extension) => extension.definition.storageIndexes?.length))
      throw new Error("Extension storage index installation is unavailable");
    validate();
    return;
  }
  const enabled = runtime?.extensions ?? [];
  const former = replaced?.extensions.filter(({ id }) => !enabled.some((extension) => extension.id === id)) ?? [];
  const activity = hasResourceActivity(runtime);
  await service.installIndexes(
    [
      ...enabled.map((extension) => ({
        owner: { workbenchId: projectId, extensionId: extension.id },
        definitions: resolveCollectionIndexes(extension.definition.storageIndexes ?? [], "project", projectId),
      })),
      ...former.map(({ id }) => ({ owner: { workbenchId: projectId, extensionId: id }, definitions: [] })),
      ...(activity || hasResourceActivity(replaced)
        ? [
            {
              owner: activityStorageOwner(projectId),
              definitions: activity ? resourceActivityIndexes : [],
              hostManaged: true,
            },
          ]
        : []),
    ],
    validate,
  );
};

export const installRuntimeCandidate = async <T>({
  state,
  storage,
  projectId,
  runtime,
  validate,
  publish,
}: {
  state: ProjectState;
  storage?: ExtensionStorageIndexService;
  projectId: string;
  runtime: ExtensionRuntime;
  validate: () => void;
  publish: () => T;
}) => {
  validate();
  const previous = state.current?.runtime;
  const indexesChanged = previous && runtimeIndexSignature(previous) !== runtimeIndexSignature(runtime);
  const resume =
    indexesChanged || state.indexesUntrusted
      ? await state.executions.pauseInstallation(state.loadStartedAt)
      : undefined;
  try {
    validate();
    await installExtensionStorageIndexes(storage, projectId, runtime, validate, previous);
    try {
      validate();
    } catch (error) {
      // An invalidation can arrive after transaction validation, during the actual commit.
      if (indexesChanged || !previous || state.indexesUntrusted) {
        state.indexesUntrusted = true;
        await installExtensionStorageIndexes(storage, projectId, previous, undefined, runtime);
        state.indexesUntrusted = false;
      }
      throw error;
    }
    state.indexesUntrusted = false;
    return publish();
  } finally {
    resume?.();
  }
};
