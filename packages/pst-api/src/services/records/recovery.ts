import { join } from "node:path";
import { RecoveryPointError, type RestoreProjectInput } from "pst-api-contracts";
import { captureRecoverySnapshot, readRecoverySnapshot } from "pstdio-records";
import { privateRecordSpace } from "../core-records/preferences-store";
import { captureRecoveryAssets } from "./recovery-assets";
import { readSlots, recoveryRoot, rotateRecovery } from "./recovery-files";
import { restoreProjectPoint } from "./recovery-restore";
import type { SpaceHandle } from "./service";
import { privateFile } from "./space-file";
import type { AppRecordsInput, RecordsOwner, RecordsService } from "./types";

export const createProjectRecovery = (input: {
  context: AppRecordsInput;
  records: RecordsService;
  open(owner: RecordsOwner): Promise<SpaceHandle>;
  exists(owner: RecordsOwner): boolean;
}) => {
  const { context, records, open, exists } = input;
  const exclusive = <T>(projectId: string, run: () => Promise<T>) =>
    records.withProjectAdmission(projectId, "recovery", run);
  const shared = (projectId: string) => ({ projectId, ownerId: "core" });
  const writer = (projectId: string) => async (dir: string, capturedAt: string) => {
    const lease = await context.privateOwner?.();
    const store = (await open(shared(projectId))).store;
    const path = await captureRecoverySnapshot(store, dir, capturedAt);
    await captureRecoveryAssets(path, context.storageRoot, shared(projectId));
    if (!lease) return;
    lease.signal.throwIfAborted();
    const userId = privateRecordSpace(lease).namespace;
    const owner: RecordsOwner = {
      ...shared(projectId),
      space: { type: "private", userId },
      signal: lease.signal,
    };
    if (!exists(owner)) return;
    const personal = await captureRecoverySnapshot((await open(owner)).store, dir, capturedAt);
    await captureRecoveryAssets(personal, context.storageRoot, owner);
    lease.signal.throwIfAborted();
    return privateFile(userId);
  };
  return {
    exclusive,
    async projects() {
      const ids: string[] = [];
      let after: string | undefined;
      while (true) {
        const projects = context.local.projects.page(after, 200);
        for (const { id } of projects) {
          const root = recoveryRoot(context.home, id);
          if (root && readSlots(root).length) ids.push(id);
        }
        if (projects.length < 200) return ids;
        after = projects.at(-1)!.id;
      }
    },
    capture: (projectId: string, now = new Date()) =>
      exclusive(projectId, async () => {
        const root = recoveryRoot(context.home, projectId, true)!;
        await rotateRecovery(root, now, writer(projectId));
      }),
    restore: (projectId: string, target: RestoreProjectInput) =>
      exclusive(projectId, async () => {
        try {
          return await restoreProjectPoint({
            root: recoveryRoot(context.home, projectId),
            projectId,
            target,
            storageRoot: context.storageRoot,
            records,
            space: await open(shared(projectId)),
            write: writer(projectId),
          });
        } catch (error) {
          if (error instanceof RecoveryPointError) throw error;
          throw new RecoveryPointError(
            "Restore could not be completed. Check the saved files and available disk space.",
            { cause: error },
          );
        }
      }),
    list: (projectId: string) =>
      exclusive(projectId, async () => {
        const root = recoveryRoot(context.home, projectId);
        if (!root) return [];
        const slots = readSlots(root);
        if (!slots.length) return [];
        const { store } = await open(shared(projectId));
        await store.durable();
        const current = store.liveOwners();
        const points = new Map<string, ReturnType<typeof readRecoverySnapshot>>();
        return slots.map(({ hours, capturedAt, directory }) => {
          const point = points.get(directory) ?? readRecoverySnapshot(join(root, directory, "project.db"), projectId);
          points.set(directory, point);
          if (point.capturedAt !== capturedAt) throw new Error("Recovery capture time mismatch");
          const extensions = [...new Set([...current, ...point.owners])].filter((owner) => owner !== "core").sort();
          return { hours, capturedAt, extensions };
        });
      }),
  };
};
