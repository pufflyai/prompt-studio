import { readBlockedFolders } from "./runtime-client";
import type { RuntimeDescriptor } from "./runtime-descriptor";

/**
 * macOS applies the folder permissions of the program that ran pst to a runtime pst starts. Names the
 * project folders that leaves unreadable. The desktop app replaces such a runtime when it opens.
 */
export const warnAboutBlockedFolders = async (
  started: RuntimeDescriptor,
  platform: NodeJS.Platform = process.platform,
  warn: (message: string) => void = (message) => process.stderr.write(`${message}\n`),
) => {
  if (platform !== "darwin") return;
  const blocked = await readBlockedFolders(started);
  if (!blocked.length) return;
  warn(
    `Prompt Studio cannot read ${blocked.join(", ")}. macOS applied the folder permissions of the program that ran pst. Open the Prompt Studio app to repair this, or run "pst close" and start pst again from a program that can read them.`,
  );
};
