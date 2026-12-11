import { createContext } from "react";

export interface MarkdownUploadedImage {
  source: string;
  /** Release an upload that the editor closed before it could insert. */
  discard(): Promise<void>;
}

export interface MarkdownImageFiles {
  upload(file: File): Promise<MarkdownUploadedImage>;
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
  "image/vnd.microsoft.icon",
];
