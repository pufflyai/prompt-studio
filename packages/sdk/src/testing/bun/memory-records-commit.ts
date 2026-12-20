import type {
  ExtensionAssetsApi,
  RecordKindDeclarations,
  RecordOutcome,
  Records,
} from "pst-api-contracts/extension-kernel";
import type { Replica } from "pstdio-records";
import type { LocalObservations } from "pstdio-records/local-observations";
import { compileMemoryRecordEdits } from "./memory-records-edits";
import { memoryAssetRefs, memoryFingerprint } from "./memory-records-values";

export const createMemoryRecordCommit = (input: {
  replica: Replica;
  device: string;
  owner: string;
  qualified(id: string): string;
  kinds: RecordKindDeclarations;
  assets: ExtensionAssetsApi;
  observations: LocalObservations;
  ready(): Promise<void>;
  serial<T>(run: () => Promise<T>): Promise<T>;
  operation(id: string): string;
  observed(token: string | undefined): { base: number; local: unknown } | undefined;
  outcome(id: string): RecordOutcome | undefined;
}) => {
  const commit: Records["commit"] = (request) => {
    const owned = structuredClone(request),
      fingerprint = memoryFingerprint(owned);
    return input.serial(async () => {
      await input.ready();
      const { replica } = input,
        store = replica.store;
      const id = input.operation(owned.operationId),
        previous = replica.admission(id);
      if (previous) {
        if (previous.fingerprint !== fingerprint) throw new Error("operation_id_reused");
        const result = input.outcome(owned.operationId);
        if (!result) throw new Error("operation_outcome_unknown");
        return result;
      }
      await input.assets.verifyComplete(memoryAssetRefs(owned.edits));
      await input.ready();
      const changes = compileMemoryRecordEdits(replica, input.owner, input.kinds, owned.edits);
      const mark = input.observed(owned.observed);
      const conflicts = owned.conditional && mark ? input.observations.conflicts(mark.local, changes) : [];
      conflicts.push(
        ...input.observations.guardConflicts(owned.localGuards, {
          owner: input.owner,
          qualify: input.qualified,
          read: (id) => store.liveRevision(id),
          observe: (token) => input.observed(token)!,
        }),
      );
      const admission = { fingerprint, result: { localOnly: !!replica.orderer?.immediate } };
      if (conflicts.length) {
        store.commit({
          outcomes: [
            {
              save: id,
              status: "refused",
              detail: {
                status: "refused",
                conflicts,
                admission,
                save: {
                  id,
                  device: input.device,
                  base: mark?.base ?? store.meta().appliedPos,
                  conditional: true,
                  changes,
                  at: Date.now(),
                },
              },
            },
          ],
        });
      } else {
        const before = new Map([...new Set(changes.map((change) => change.id))].map((id) => [id, store.get(id)]));
        const save = replica.save(changes, { id, conditional: owned.conditional, base: mark?.base, admission });
        input.observations.record(save.changes, before, (id) => store.get(id));
      }
      await store.durable();
      return input.outcome(owned.operationId)!;
    });
  };
  return commit;
};
