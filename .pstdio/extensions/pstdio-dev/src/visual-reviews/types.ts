export interface Evidence {
  pr: number;
  title: string;
  description: string;
  source: string;
  images: { label: string; hash: string }[];
}

export type Decision = { status: "approved" } | { status: "rejected"; comment: string };
export const commentLimit = 2000;

export interface Review extends Evidence {
  fingerprint: string;
  revision: string;
  decision: Decision | null;
}

export interface ScreenshotProps {
  hash: string;
  label: string;
  zoom: boolean;
  onReady: (hash: string) => void;
}
