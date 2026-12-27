import { createHash } from "node:crypto";
import type { ResourceParticipant, ResourceViewParticipant } from "pst-api-contracts/extension-kernel";

const alias = (personId: string) => `Member ${createHash("sha256").update(personId).digest("hex").slice(0, 8)}`;
export const participantIdentity = (
  personId: string,
  deviceId: string,
  actor: ResourceParticipant["actor"],
): ResourceParticipant => ({ personId, deviceId, actor, displayName: alias(personId) });
export const openParticipantView = (participant: ResourceParticipant): ResourceViewParticipant => ({
  ...participant,
  viewId: crypto.randomUUID(),
});
export const nativeParticipantLabel = (login: { accountId: string } | null) => ({
  label: login ? alias(login.accountId) : "Local editor",
  deviceName: "Device",
});
