import type { JsonObject } from "@pstdio/sdk/extensions";

/** A note's title is the first heading of its text, so it is written like the rest of the note. */
const titleLine = /^#(?:[ \t]+([^\n]*))?(?:\n+|$)/;

/** A new note has no title yet. Lists still need a name for it. */
export const shownTitle = (title: string) => title || "Untitled";

export const withTitle = (title: string, content: string) => `# ${title}\n\n${content}`;

/** Text without a heading on top leaves the title as it was. */
export const splitTitle = (text: string): JsonObject => {
  const heading = titleLine.exec(text);
  return heading ? { title: (heading[1] ?? "").trim(), content: text.slice(heading[0].length) } : { content: text };
};
