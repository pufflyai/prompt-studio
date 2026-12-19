import type { ResourceActivityEntry } from "pstdio-api-contracts";
import type { JsonObject } from "pstdio-api-contracts/extension-kernel";
import { activityHash, activityJson } from "./activity-values";

const fields = ["resolved", "sessionId", "handoffError"] as const;
const immutableEntry = (value: JsonObject) =>
  Object.fromEntries(Object.entries(value).filter(([key]) => !fields.some((field) => field === key)));

export const activityStateEdit = (entry: ResourceActivityEntry, next: ResourceActivityEntry) => {
  if (activityHash(immutableEntry(activityJson(entry))) !== activityHash(immutableEntry(activityJson(next))))
    throw new Error("Only discussion state can change.");
  const set: JsonObject = {};
  const unset: string[] = [];
  for (const field of fields) {
    if (next[field] === entry[field]) continue;
    if (next[field] === undefined) unset.push(`/${field}`);
    else set[`/${field}`] = next[field];
  }
  return { set, unset };
};
