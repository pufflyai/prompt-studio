import { identitySchema } from "pstdio-sync-contracts";
import { z } from "zod";
import { readPrivateFile, serializeNativeWrite, writePrivateFile } from "./private-file";

const localProjectsSchema = z.array(z.strictObject({ deviceId: identitySchema, projectId: identitySchema }));

// Keep independently created identities in device-owned storage. The Cloud-copy catalog
// still has to be readable by earlier host versions that validate its file strictly.
export const createLocalProjectStore = (accountFile: string) => {
  const path = `${accountFile}.local-projects.json`;
  const read = () => readPrivateFile(path, localProjectsSchema, []);
  const remove = (deviceId: string, projectIds: ReadonlySet<string>) =>
    serializeNativeWrite(path, async () => {
      if (projectIds.size === 0) return;
      const entries = await read();
      const kept = entries.filter((entry) => entry.deviceId !== deviceId || !projectIds.has(entry.projectId));
      if (kept.length !== entries.length) await writePrivateFile(path, kept);
    });
  return {
    list: (deviceId: string) =>
      serializeNativeWrite(path, async () =>
        (await read()).filter((entry) => entry.deviceId === deviceId).map(({ projectId }) => projectId),
      ),
    register: (deviceId: string, projectId: string) =>
      serializeNativeWrite(path, async () => {
        const entries = await read();
        if (entries.some((entry) => entry.deviceId === deviceId && entry.projectId === projectId)) return;
        await writePrivateFile(path, [...entries, { deviceId, projectId }]);
      }),
    remove,
  };
};
