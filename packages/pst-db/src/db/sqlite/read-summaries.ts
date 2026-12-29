import type { Database } from "bun:sqlite";
import { isDeepStrictEqual } from "node:util";
import { execute, type Request, type Response } from "./requests";

// Paging often repeats the identical count and empty preflight queries.
// Reuse only small summaries on the worker. Never retain record bodies.
// A connection owns at most 16 entries of up to 32 KiB serialized each.
type Read = Extract<Request, { type: "page" | "aggregate" }>;
type Entry = { request: Read; response: Response<Read> };
const sameRead = (left: Read, right: Read) =>
  left.type === right.type && left.plan.revision === right.plan.revision && isDeepStrictEqual(left, right);

export function createWorkerExecutor(db: Database) {
  const entries: Entry[] = [];
  const snapshot = db.query("SELECT total_changes(),data_version FROM pragma_data_version");
  let previous: unknown[] | undefined;
  return async function run(request: Request) {
    if (request.transaction && !db.inTransaction) {
      entries.length = 0;
      return execute(db, request);
    }
    if (request.type !== "page" && request.type !== "aggregate") {
      // SQLite counts rolled-back writes as changes, so undo explicitly invalidates reads.
      if (request.type === "control" && request.sql.startsWith("ROLLBACK")) entries.length = 0;
      return execute(db, request);
    }
    // The request carries the full owner, index definitions, cursor and revision.
    // Also check local writes and commits by other connections before reusing reads.
    const generation = snapshot.values()[0];
    if (!isDeepStrictEqual(generation, previous)) entries.length = 0;
    previous = generation;
    const match = entries.find((entry) => sameRead(entry.request, request));
    if (match) return match.response;
    const response = await execute(db, request);
    remember(entries, { request, response });
    return response;
  };
}

function remember(entries: Entry[], entry: Entry) {
  const { response } = entry;
  if ("records" in response && response.records.length) return;

  if (Buffer.byteLength(JSON.stringify(entry)) <= 32768) {
    if (entries.length >= 16) entries.shift();
    entries.push(entry);
  }
}
