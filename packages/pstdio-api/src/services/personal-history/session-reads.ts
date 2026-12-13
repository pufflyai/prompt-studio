import type { SessionQueuedMessagesResponse } from "pstdio-api-contracts";
import type { z } from "zod";
import type { personalSessionSchema } from "./record-schemas";

type ParsedSession = z.infer<typeof personalSessionSchema>;
export type PersonalSession = Omit<ParsedSession, "usage_json"> & {
  usage_json: Exclude<ParsedSession["usage_json"], undefined>;
};

/** Point and preview reads shared by the Legacy and Records history owners. */
export interface HistorySessionReads {
  getSession(id: string, projectId?: string, options?: { signal?: AbortSignal }): Promise<PersonalSession | null>;
  queuedMessages(
    id: string,
    projectId?: string,
    options?: { signal?: AbortSignal },
  ): Promise<SessionQueuedMessagesResponse | null>;
}
