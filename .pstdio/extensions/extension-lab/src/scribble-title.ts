import type { JsonObject } from "@pstdio/sdk/extensions";

/** A note's title is the first heading of its text, so it is written like the rest of the note. */
const titleLine = /^#(?:[ \t]+([^\n]*))?(?:\n+|$)/;

/** A new note has no title yet. Lists still need a name for it. */
export const shownTitle = (title: string) => title || "Untitled";

const plainTitle = (line = "") => line.replaceAll("&#x20;", " ").trim();

export const withTitle = (title: string, content: string, heading?: string) => {
  // The line as it was written, unless a rename replaced the title since. The editor restarts when text it
  // saved comes back different, even by a space.
  const kept = heading && plainTitle(titleLine.exec(heading)?.[1]) === title && (heading.endsWith("\n") || !content);
  return (kept ? heading : `# ${title}\n\n`) + content;
};

/** Text without a heading on top leaves the title as it was. */
export const splitTitle = (text: string): JsonObject => {
  const heading = titleLine.exec(text);
  if (!heading) return { content: text };
  return { title: plainTitle(heading[1]), heading: heading[0], content: text.slice(heading[0].length) };
};
