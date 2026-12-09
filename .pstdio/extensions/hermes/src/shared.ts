import { eventRef } from "@pstdio/sdk/extensions";

export const harnessId = "pstdio.hermes.harness.hermes";

export const changed = eventRef({ extensionId: "pstdio.hermes", id: "supervisor.changed" });

export interface SessionReply {
  id: string;
  role: "user" | "assistant";
  text: string;
  author?: string;
  createdAt?: number;
}
