export interface Evidence {
  pr: number;
  title: string;
  description: string;
  source: string;
  images: { label: string; hash: string }[];
}

export type Decision = { status: "approved" } | { status: "rejected"; comment: string };
export const commentLimit = 2000;
// Ten decisions, even with fully escaped comments, fit within one 256 KiB record.
export const historyLimit = 10;

export interface Review extends Evidence {
  previewExpiresAt?: string;
  fingerprint: string;
  revision: string;
  decision: Decision | null;
  activity: ReviewEvent[];
}

export interface ScreenshotProps {
  hash: string;
  label: string;
  onReady: (hash: string) => void;
}

export type ReviewEvent = {
  source: string;
  at?: string;
} & (
  | { kind: "submitted" | "updated"; changes?: string }
  | { kind: "approved" }
  | { kind: "rejected"; comment: string }
);

export const decisionEvent = (decision: Decision, source: string, at?: string) => {
  if (decision.status === "rejected") return { kind: "rejected" as const, comment: decision.comment, source, at };
  return { kind: "approved" as const, source, at };
};
