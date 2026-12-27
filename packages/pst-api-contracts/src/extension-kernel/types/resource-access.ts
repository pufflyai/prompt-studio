import type { ResourceRef } from "./resources";

/** Supplied only by the host. A display alias is never an identifier. */
export type ResourceParticipant = {
  personId: string;
  deviceId: string;
  displayName: string;
  actor: { kind: "human" } | { kind: "agent"; requestId: string } | { kind: "automation"; runId: string };
};
export type ResourceViewParticipant = ResourceParticipant & { viewId: string };
export type ResourceOperation = "view" | "join-presence" | "broadcast" | "supply-agent-context" | "approve";
export type ResourceAccessRequest = {
  resource: Pick<Required<ResourceRef>, "type" | "projectId" | "extensionId" | "id">;
  operation: ResourceOperation;
  participant: ResourceParticipant;
};
export type ResourceAccessDecision =
  | { allowed: true; participant: ResourceParticipant }
  | { allowed: false; reason: string };
