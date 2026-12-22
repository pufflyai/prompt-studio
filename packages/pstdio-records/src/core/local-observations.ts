import { diff } from "./paths";
import type { Change, RecordState } from "./types";

const overlap = (a: string, b: string) => !a || !b || a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
const paths = (change: Change) =>
  change.del ? [""] : [...Object.keys(change.set ?? {}), ...(change.unset ?? []), ...Object.keys(change.text ?? {})];

/** Host-only local overlap history. Reopening or eviction expires earlier observations. */
export class LocalObservations {
  private readonly nonce = crypto.randomUUID();
  private generation = 0;
  private floor = 0;
  private writes = new Map<string, { id: string; path: string; generation: number }>();
  private byRecord = new Map<string, Map<string, { id: string; path: string; generation: number }>>();

  snapshot() {
    return [this.nonce, this.generation] as const;
  }

  conflicts(mark: unknown, changes: Change[]) {
    if (
      !Array.isArray(mark) ||
      mark.length !== 2 ||
      mark[0] !== this.nonce ||
      !Number.isSafeInteger(mark[1]) ||
      mark[1] < this.floor ||
      mark[1] > this.generation
    )
      throw new Error("observation_expired");
    const hits = new Map<string, { id: string; path: string }>();
    for (const change of changes) {
      for (const path of paths(change)) {
        if (
          [...(this.byRecord.get(change.id)?.values() ?? [])].some(
            (write) => write.generation > mark[1] && overlap(path, write.path),
          )
        )
          hits.set(`${change.id}\0${path}`, { id: change.id, path: path || "#exists" });
      }
    }
    return [...hits.values()];
  }

  guardConflicts(
    guards: { id: string; at: string | null }[] = [],
    input: {
      owner: string;
      qualify(id: string): string;
      read(id: string): { kind: string; rev: number } | null;
      observe(token: string): { base: number; local: unknown };
    },
  ) {
    if (!Array.isArray(guards) || guards.length > 1000) throw new Error("Invalid local guards");
    const conflicts = [];
    for (const guard of guards) {
      const id = input.qualify(guard.id);
      const row = input.read(id);
      if (guard.at === null) {
        if (!row) continue;
      } else {
        const { base, local } = input.observe(guard.at);
        if (
          row?.kind.startsWith(`${input.owner}/`) &&
          row.rev <= base &&
          !this.conflicts(local, [{ id, kind: row.kind, del: true }]).length
        )
          continue;
      }
      conflicts.push({ id, path: "#exists" });
    }
    return conflicts;
  }

  record(
    changes: Change[],
    before: Map<string, RecordState | undefined>,
    read: (id: string) => RecordState | undefined,
  ) {
    const writes: { id: string; path: string }[] = [];
    for (const id of new Set(changes.map((change) => change.id))) {
      const old = before.get(id);
      const next = read(id);
      if ((!old || old.vdeleted) !== (!next || next.vdeleted)) {
        writes.push({ id, path: "" });
        continue;
      }
      if (!old || !next || old.vdeleted || next.vdeleted) continue;
      const changed = diff(old.val, next.val);
      writes.push(...[...Object.keys(changed.set), ...changed.unset].map((path) => ({ id, path })));
    }
    if (!writes.length) return;
    this.generation++;
    for (const write of writes) this.stamp(write);
  }

  private stamp(write: { id: string; path: string }) {
    const key = `${write.id}\0${write.path}`;
    this.writes.delete(key);
    const stamp = { ...write, generation: this.generation };
    this.writes.set(key, stamp);
    const paths = this.byRecord.get(write.id) ?? new Map();
    paths.set(write.path, stamp);
    this.byRecord.set(write.id, paths);
    if (this.writes.size > 10000) {
      const oldest = this.writes.entries().next().value!;
      this.floor = Math.max(this.floor, oldest[1].generation);
      this.writes.delete(oldest[0]);
      const oldPaths = this.byRecord.get(oldest[1].id)!;
      oldPaths.delete(oldest[1].path);
      if (!oldPaths.size) this.byRecord.delete(oldest[1].id);
    }
  }
}
