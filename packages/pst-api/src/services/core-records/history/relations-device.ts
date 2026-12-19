import type { HistoryLinkOwnership } from "./relations-owner";
import type { HistoryLinkBinding, HistoryRelationInput } from "./relations-types";

/** Device routing belongs to the source file's account, independently of the current sign-in. */
export const historyBindingDevice = (
  input: HistoryRelationInput,
  ownership: HistoryLinkOwnership,
  bound: HistoryLinkBinding,
  deviceId = bound.source.deviceId,
  name = deviceId,
) => {
  let ownerId = "";
  if (bound.owner.space?.type === "private") {
    const identity: unknown = JSON.parse(bound.owner.space.userId);
    if (
      !Array.isArray(identity) ||
      identity.length !== 2 ||
      identity.some((value) => typeof value !== "string" || !value)
    )
      throw new Error("History relation has an invalid account namespace");
    ownerId = identity[1] as string;
  } else if (bound.source.deviceId === input.deviceId) {
    ownerId = ownership.claimed(bound.source)?.owner.accountId ?? "";
  }
  return { ownerId, id: deviceId, name };
};
