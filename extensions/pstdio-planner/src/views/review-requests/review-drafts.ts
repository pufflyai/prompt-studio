import { createContext } from "react";
import type { toSavedPromptState } from "./review-question-prompt";

// One map per mounted queue and project. Only unfinished answers survive switching tickets.
export type ReviewDraft = ReturnType<typeof toSavedPromptState>;
export const ReviewDrafts = createContext<Map<string, ReviewDraft> | undefined>(undefined);
