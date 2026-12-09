import { eventRef } from "@pstdio/sdk/extensions";

export const changed = eventRef({ extensionId: "pstdio.hermes", id: "supervisor.changed" });
export const projectActivity = "project-activity";

export interface Thread {
  id: string;
  title: string;
}

export interface Message {
  id: string;
  role: "user" | "hermes" | "activity";
  text: string;
  time: string;
  replyToId?: string;
}
