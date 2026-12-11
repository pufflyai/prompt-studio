import { createContext } from "react";

export interface MarkdownImageFiles {
  upload(file: File): Promise<string>;
  read(source: string, signal: AbortSignal): Promise<Blob | null>;
}

export const MarkdownImageFilesContext = createContext<MarkdownImageFiles | undefined>(undefined);

export const markdownImageFileTypes = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/avif",
  "image/bmp",
  "image/x-icon",
];
