import type { ReferenceQuery } from "pstdio-records";
import { assertOwner, kindName, ownerKey, requestHash } from "./identity";
import type { SpaceHandle } from "./service";
import type { HostRecordReferences } from "./types";

type RefCursor = NonNullable<ReferenceQuery["after"]>;

export const readHostReferences = async (
  open: (owner: HostRecordReferences["owner"]) => Promise<SpaceHandle>,
  query: HostRecordReferences,
) => {
  if (!Number.isInteger(query.limit) || query.limit < 1 || query.limit > 200)
    throw new Error("Reference pages accept 1 to 200 rows");
  if (typeof query.target !== "string" || !query.target || query.target.includes("\0"))
    throw new Error("Invalid reference address");
  if (query.dir !== "in" && query.dir !== "out") throw new Error("Invalid reference direction");
  if (query.source) assertOwner(query.source.ownerId);
  const key = requestHash([
    ownerKey(query.owner),
    query.target,
    query.dir,
    query.role ?? null,
    query.source?.ownerId ?? null,
    query.source?.kind ?? null,
  ]);
  let after: RefCursor | undefined;
  if (query.after) {
    const cursor = JSON.parse(Buffer.from(query.after, "base64url").toString("utf8"));
    if (
      !Array.isArray(cursor) ||
      cursor.length !== 2 ||
      cursor[0] !== key ||
      !Array.isArray(cursor[1]) ||
      cursor[1].length !== 3 ||
      !cursor[1].every((part: unknown) => typeof part === "string")
    )
      throw new Error("Cursor belongs to another reference query");
    after = cursor[1] as RefCursor;
  }
  const handle = await open(query.owner);
  await handle.store.durable();
  query.owner.signal?.throwIfAborted();
  const result = handle.store.referencePage({
    id: query.target,
    dir: query.dir,
    role: query.role,
    limit: query.limit,
    after,
    owner: query.source?.ownerId,
    kind: query.source?.kind ? kindName(query.source.ownerId, query.source.kind) : undefined,
  });
  return {
    rows: result.rows,
    next: result.next ? Buffer.from(JSON.stringify([key, result.next])).toString("base64url") : null,
  };
};
