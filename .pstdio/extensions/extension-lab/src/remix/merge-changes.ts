import type { ResourceActivityEntry as Entry } from "@pstdio/sdk/extensions";

const mergeWindow = 3_600_000;

const isEdit = (entry: Entry) => entry.kind === "change" && Boolean(entry.changes?.length);
const continues = (newer: Entry | undefined, older: Entry) =>
  newer !== undefined &&
  isEdit(newer) &&
  isEdit(older) &&
  newer.author.id === older.author.id &&
  Date.parse(newer.createdAt) - Date.parse(older.createdAt) < mergeWindow;

/** Keeps the newest value of each field with the value it had before the first of these edits. */
const join = (newer: Entry, older: Entry): Entry => {
  const changes = [...(newer.changes ?? [])];
  for (const change of older.changes ?? []) {
    const index = changes.findIndex(({ field }) => field === change.field);
    if (index < 0) changes.push(change);
    else changes[index] = { ...changes[index]!, before: change.before, beforeLabel: change.beforeLabel };
  }
  return { ...newer, changes };
};

/**
 * Edits one person makes to an issue within an hour read as one, and edits that end where they began disappear.
 * Takes the entries of one issue, newest first. The platform keeps every entry on the issue itself.
 */
export const mergeChanges = (entries: readonly Entry[]) => {
  const merged: Entry[] = [];
  let previous: Entry | undefined;
  for (const entry of entries) {
    if (continues(previous, entry)) merged[merged.length - 1] = join(merged.at(-1)!, entry);
    else merged.push(entry);
    previous = entry;
  }
  return merged.flatMap((entry) => {
    if (!isEdit(entry)) return [entry];
    const changes = entry.changes!.filter(({ before, after }) => before !== after);
    return changes.length ? [{ ...entry, changes }] : [];
  });
};
