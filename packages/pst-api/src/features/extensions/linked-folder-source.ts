import { existsSync } from "node:fs";
import { z } from "zod";
import { hashExtensionSourceAsync } from "./extension-preparation";

// A linked install copies a folder that someone else keeps editing, for example one synced by OneDrive. The host runs
// its own copy with its own dependencies, so `node_modules` never enters the shared folder. The source reference keeps
// the folder and its hash at install time; a different hash later offers an update.

const PREFIX = "link:";
const linkedFolderSchema = z.object({ path: z.string().min(1), hash: z.string().regex(/^[a-f0-9]{64}$/) });
export type LinkedFolder = z.infer<typeof linkedFolderSchema>;

export const linkedFolderRef = (folder: LinkedFolder) => `${PREFIX}${JSON.stringify(linkedFolderSchema.parse(folder))}`;

export const parseLinkedFolderRef = (ref: string | null | undefined): LinkedFolder | null => {
  if (!ref?.startsWith(PREFIX)) return null;
  try {
    return linkedFolderSchema.parse(JSON.parse(ref.slice(PREFIX.length)));
  } catch {
    return null;
  }
};

/** An unavailable folder, such as one OneDrive has not synced to this device yet, is not a pending update. */
export const linkedFolderChanged = async (folder: LinkedFolder) =>
  existsSync(folder.path) && (await hashExtensionSourceAsync(folder.path).catch(() => folder.hash)) !== folder.hash;
