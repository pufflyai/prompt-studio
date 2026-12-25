import type { z } from "zod";
import type { personalWorkspaceSchema } from "./record-schemas";

export type PersonalWorkspace = z.infer<typeof personalWorkspaceSchema>;

/** Host reads shared by the Legacy and Records history owners. */
export interface HistoryWorkspaceReads {
  getWorkspace(id: string, projectId?: string, options?: { signal?: AbortSignal }): Promise<PersonalWorkspace | null>;
  getWorkspaceByShorthand(
    projectId: string,
    shorthand: string,
    options?: { signal?: AbortSignal },
  ): Promise<PersonalWorkspace | null>;
}
