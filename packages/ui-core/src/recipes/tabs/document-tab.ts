import type { ReactNode } from "react";

export interface DocumentTab {
  id: string;
  title: string;
  preview?: boolean;
  content: ReactNode;
  icon?: ReactNode;
}
