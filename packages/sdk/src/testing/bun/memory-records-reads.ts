import type { RecordKindDeclarations, Records, RecordView } from "pstdio-api-contracts/extension-kernel";
import type { Cursor, RecordState, Store } from "pstdio-records";
import type { LocalObservations } from "pstdio-records/local-observations";
import { assertQueryShape } from "pstdio-records/query-shape";
import { memoryRecordValue } from "./memory-records-edits";
import { decodeMemoryToken, encodeMemoryToken, memoryFingerprint } from "./memory-records-values";

export const createMemoryRecordReads = (input: {
  owner: string;
  scope: string;
  instance: string;
  kinds: RecordKindDeclarations;
  store: Store;
  observations: LocalObservations;
  ready(): Promise<void>;
}) => {
  const { owner, scope, instance, kinds, store, ready } = input;
  const qualified = (id: string) => {
    if (typeof id !== "string" || !id || id.includes("\0")) throw new Error("Record ID must be nonempty text");
    return `${owner}:${id}`;
  };
  const local = (id: string) => (id.startsWith(`${owner}:`) ? id.slice(owner.length + 1) : id);
  const at = () =>
    encodeMemoryToken([1, instance, store.meta().epoch, store.meta().appliedPos, input.observations.snapshot()]);
  const observed = (token: string | undefined) => {
    if (token === undefined) return undefined;
    const value = decodeMemoryToken(token);
    if (
      !Array.isArray(value) ||
      value.length !== 5 ||
      value[0] !== 1 ||
      value[1] !== instance ||
      value[2] !== store.meta().epoch
    )
      throw new Error("Observation belongs to another Records space");
    if (!Number.isSafeInteger(value[3]) || value[3] < 0 || value[3] > store.meta().appliedPos)
      throw new Error("Invalid observed position");
    return { base: value[3] as number, local: value[4] as unknown };
  };
  const view = (row: RecordState | undefined) => {
    if (!row || row.vdeleted || !row.kind.startsWith(`${owner}/`)) return undefined;
    const result: RecordView = {
      id: local(row.id),
      kind: row.kind.slice(owner.length + 1),
      rev: row.rev,
      at: at(),
      value: memoryRecordValue(row.val, store.schema[row.kind]?.refs, owner, false),
    };
    return result;
  };
  const kindName = (kind: string) => {
    if (!Object.hasOwn(kinds, kind)) throw new Error(`Undeclared record kind: ${kind}`);
    return `${owner}/${kind}`;
  };
  const query: Records["query"] = async (input) => {
    await ready();
    const kind = kindName(input.kind);
    assertQueryShape(store.schema[kind]!, input);
    const queryScope = memoryFingerprint([scope, input.kind, input.where ?? {}, input.orderBy ?? "id", !!input.desc]);
    let after: Cursor | undefined;
    if (input.after) {
      const token = decodeMemoryToken(input.after);
      if (
        !Array.isArray(token) ||
        token.length !== 3 ||
        token[0] !== instance ||
        token[1] !== queryScope ||
        !Array.isArray(token[2]) ||
        token[2].length !== 2 ||
        typeof token[2][1] !== "string"
      )
        throw new Error("Cursor belongs to another Records query");
      after = token[2] as Cursor;
    }
    const where = { ...input.where };
    if (typeof where.id === "string") where.id = qualified(where.id);
    const page = store.query({ ...input, kind, where, after });
    return {
      rows: page.rows.map((row) => view(store.get(row.id))!),
      at: at(),
      next: page.next ? encodeMemoryToken([instance, queryScope, page.next]) : null,
      ...(page.total !== undefined && { total: page.total }),
    };
  };
  return { qualified, local, observed, view, kindName, query, at };
};
