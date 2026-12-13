import type { CommandSource } from "@pstdio/sdk/extensions";

export interface ActorRef {
  type: "human" | "agent" | "automation";
  id: string;
  displayName: string;
  harnessId?: string;
  model?: string;
}

export const actorFromSource = (source: CommandSource | undefined, id = "planner-command"): ActorRef => {
  if (source === "schedule" || source === "automation" || source === "event") {
    return { type: "automation", id, displayName: "Planner automation" };
  }
  if (source === "cli") return { type: "agent", id, displayName: "Agent" };
  return { type: "human", id, displayName: "User" };
};
