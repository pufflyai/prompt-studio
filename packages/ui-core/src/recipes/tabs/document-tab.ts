import type { ReactNode } from "react";

export interface DocumentTab {
  id: string;
  title: string;
  content: ReactNode;
  icon?: ReactNode;
}
