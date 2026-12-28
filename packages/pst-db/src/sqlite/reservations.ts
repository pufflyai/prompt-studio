import { createStorageId } from "pst-api-contracts";
import { coreOwnerId } from "pst-sync/records";
import { type Scope, scopeSchema } from "pst-sync-contracts";
import { openRecordStore } from "./record-store";

type Declaration = {
  authority?: "local" | "relay";
  path: string;
  scope: Scope;
  prefix: string;
  kind: string;
  first: number;
};

// One immutable declaration for the isolated project. No imports, remote
// changes, deletion or renumbering. Returned identities never change here.
export function openReservations({ path, scope, prefix, kind, first, authority }: Declaration) {
  const { extensionId } = scopeSchema.parse(scope);
  if (
    extensionId === coreOwnerId ||
    !kind ||
    !Number.isSafeInteger(first) ||
    first < 1 ||
    prefix === "WS" ||
    !/^[A-Z][A-Z0-9]{0,15}$/.test(prefix)
  )
    throw Error("Invalid declaration");
  const db = openRecordStore({
    path,
    authority,
    scope: { ...scope, extensionId: coreOwnerId },
    layout: JSON.stringify(["reservations/1", extensionId, kind, prefix, first]),
    project: (input, id) => {
      if (
        !input ||
        typeof input !== "object" ||
        Array.isArray(input) ||
        input.id !== id ||
        input.prefix !== prefix ||
        input.kind !== kind ||
        input.extensionId !== extensionId ||
        !Array.isArray(input.aliases) ||
        input.aliases.length ||
        typeof input.value !== "number" ||
        !Number.isSafeInteger(input.value) ||
        input.value < first
      )
        throw Error("Unsupported core reservation");
      return { position: String(input.value).padStart(16, "0"), group: prefix, fields: null };
    },
    verifyComplete: async () => {
      throw Error("Unexpected core asset");
    },
  });
  const reserve = async (source: string[]) => {
    const ids = [...source];
    if (ids.length < 1 || ids.length > 100 || new Set(ids).size !== ids.length)
      throw Error("Invalid reservation batch");
    for (let attempt = 0; attempt < 16; attempt++) {
      const at = db.revision();
      const base = Number(db.lastPosition() ?? first - 1);
      if (!Number.isSafeInteger(base + ids.length)) throw Error("Reservation range exhausted");
      const edits = ids.map((id, i) => ({
        recordId: id,
        replace: { id, extensionId, kind, prefix, value: base + 1 + i, aliases: [] },
      }));
      if (await db.appendAtRevision({ operationId: ids[0]!, edits }, at))
        return edits.map(({ recordId: id, replace }) => ({ id, shorthand: `${prefix}-${replace.value}` }));
    }
    throw Error("Concurrent reservations prevented allocation");
  };
  const identity = (id: string) => {
    const row = db.value(id);
    if (!row) return null;
    if (typeof row !== "object" || Array.isArray(row) || typeof row.value !== "number")
      throw Error("Invalid reservation");
    return { id, kind, shorthand: `${prefix}-${row.value}`, aliases: [] };
  };
  return {
    incarnation: db.incarnation,
    identity,
    // This owner's numbers are immutable, unique and have no aliases.
    resolve(shorthand: string) {
      if (!shorthand.startsWith(`${prefix}-`)) return;
      const value = Number(shorthand.slice(prefix.length + 1));
      if (!Number.isSafeInteger(value) || value < first || shorthand !== `${prefix}-${value}`) return;
      return db.firstAt(String(value).padStart(16, "0"));
    },
    reserve,
    allocate: async (idPrefix?: string) => (await reserve([createStorageId(idPrefix)]))[0]!,
    pending: db.pending,
    close: db.close,
    [Symbol.dispose]: db.close,
  };
}
