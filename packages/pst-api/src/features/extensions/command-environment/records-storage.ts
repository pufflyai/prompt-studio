import { canonicalExtensionId } from "pst-api-contracts/extension-host";
import type { RecordsStorageApi } from "pst-api-contracts/extension-kernel";
import type { InvocationScope } from "pst-extensions";
import type { RecordsService } from "../../../services/records/types";
import { createScopedRecordModelReads } from "./record-model-reads";

const migrationDeferred = new Error("Migration deferred to the published source");

/** This factory is selected by the SQLite provider, after its kinds have been registered. */
export const createRecordsStorageApi = (input: {
  records: RecordsService;
  projectId: string;
  extensionId: string;
  runId?: string;
  signal?: AbortSignal;
  scope?: InvocationScope;
  resourceLinksReadOnly?: boolean;
  files: RecordsStorageApi["files"];
  access: { write(): Promise<void>; migrate(): Promise<boolean> };
}) => {
  const owner = {
    projectId: input.projectId,
    ownerId: canonicalExtensionId(input.extensionId),
    runId: input.runId,
    signal: input.signal,
    linksReadOnly: input.resourceLinksReadOnly,
  };
  const records = input.records.forOwner(owner);
  const readModels = input.scope ? createScopedRecordModelReads(records.readModels, input.scope) : records.readModels;
  const assets = input.records.forAssets(owner);
  const guardedRecords = new Proxy(records, {
    get(target, key, receiver) {
      if (key === "readModels") return readModels;
      if (key === "commit")
        return async (...args: Parameters<typeof records.commit>) => {
          await input.access.write();
          return target.commit(...args);
        };
      if (key === "canMigrate") return () => input.access.migrate();
      if (key === "migrate")
        return async (version: number, run: Parameters<typeof records.migrate>[1]) => {
          try {
            await target.migrate(version, async (...args) => {
              if (!(await input.access.migrate())) throw migrationDeferred;
              await run(...args);
            });
          } catch (error) {
            if (error !== migrationDeferred) throw error;
          }
        };
      if (key === "watch")
        return (...args: Parameters<typeof records.watch>) => {
          const stop = target.watch(...args);
          input.scope?.register(stop);
          return stop;
        };
      return Reflect.get(target, key, receiver);
    },
  });
  const guard = <T extends object>(target: T, writes: readonly string[]) =>
    new Proxy(target, {
      get(target, key, receiver) {
        const method = Reflect.get(target, key, receiver);
        if (typeof key === "string" && writes.includes(key) && typeof method === "function")
          return async (...args: unknown[]) => {
            await input.access.write();
            return method.apply(target, args);
          };
        return method;
      },
    });
  return {
    records: guardedRecords,
    assets: guard(assets, ["stage", "cancel"]),
    files: guard(input.files, ["put", "update", "delete"]),
  } satisfies RecordsStorageApi;
};
