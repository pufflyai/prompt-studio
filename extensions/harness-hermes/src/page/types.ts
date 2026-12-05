/** Where a Hermes conversation started. */
export type HermesSessionSource = "prompt-studio" | "slack" | "scheduled" | "event" | "activity" | "other";

export interface HermesSessionItem {
  id: string;
  title: string;
  source: HermesSessionSource;
  updatedAt: string;
  running: boolean;
  /** Prompt Studio session to open, when the conversation is one. */
  sessionId?: string;
}

export interface SupervisionState {
  enabled: boolean;
  instructions: string;
  intervalMinutes: number;
  /** Hermes's scheduled job for the regular check, when supervision is on. */
  jobId?: string;
  /** Whether Prompt Studio events reach Hermes. */
  eventsConnected: boolean;
}

export interface HermesPageData {
  profile?: string;
  slack?: { configured: boolean; state: string };
  supervision?: SupervisionState;
  sessions: HermesSessionItem[];
}
