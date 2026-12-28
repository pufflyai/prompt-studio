import { createLegacyRecordStorage, type GroupCommit } from "pst-sync/records";
import { type StorageRecord, storageLimits } from "pst-sync-contracts";
import { legacyService } from "../services/extension-storage/legacy-service";
import type { KvScope } from "../services/extension-storage/legacy-types";
import type { readers } from "./record-pages";

interface Owner {
  read: (id: string) => Promise<StorageRecord>;
  revision: () => string;
  namespacePage: ReturnType<typeof readers>["namespacePage"];
  saveGroup: (group: GroupCommit, revision: string) => Promise<{ state: string }>;
  race: Error;
}
interface Access {
  check: (scope: KvScope) => void;
  validate: (id: string, deleting?: boolean) => void;
  write: <T>(run: () => Promise<T>) => Promise<T>;
}

// Each compatibility mutation reads one baseline and issues at most one save.
// Stage that save until the callback has succeeded. Re-evaluate the condition
// on contention, without holding SQLite's writer lock over an await.
export function legacyRecords(owner: Owner) {
  return ({ check, validate, write }: Access) => {
    const read = async (id: string) => {
      validate(id);
      return owner.read(id);
    };
    const list = async (prefix: string) => {
      const rows: StorageRecord[] = [];
      const at = owner.revision();
      let after: string | undefined;
      do {
        const page = await owner.namespacePage(prefix, storageLimits.queryLimit, after);
        if (owner.revision() !== at) throw Error("Stale collection");
        for (const record of page.records) validate(record.recordId);
        rows.push(...page.records);
        after = page.next;
      } while (after);
      return rows;
    };
    const unsupported = async () => {
      throw Error("Expected an owner transaction");
    };
    const storage = createLegacyRecordStorage({
      records: {
        read,
        list,
        commit: unsupported,
        transaction: (run) => write(() => transact(owner, read, validate, run)),
      },
    });
    return legacyService(async (scope) => {
      check(scope);
      return storage.scope(scope.scope_type, scope.scope_id);
    });
  };
}

interface Writer {
  read: Owner["read"];
  commit: (group: GroupCommit) => Promise<unknown>;
}
async function transact<T>(
  owner: Owner,
  read: Owner["read"],
  validate: Access["validate"],
  run: (writer: Writer) => Promise<T>,
) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const at = owner.revision();
    let staged: GroupCommit | undefined;
    const result = await run({
      read,
      commit: async (group) => {
        if (staged) throw Error("Only one compatibility save per transaction");
        for (const edit of group.edits) validate(edit.recordId, !!edit.deleted);
        staged = group;
      },
    });
    if (owner.revision() !== at) continue;
    if (!staged) return result;
    try {
      const saved = await owner.saveGroup(staged, at);
      if (saved.state === "refused") throw Error("Compatibility save refused");
      return result;
    } catch (error) {
      if (error !== owner.race) throw error;
    }
  }
  throw owner.race;
}
