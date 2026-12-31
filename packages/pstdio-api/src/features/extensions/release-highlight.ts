import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { join } from "node:path";

// Changelogs are optional, untrusted package content. Only read the beginning of a regular file.
const readChangelog = async (path: string) => {
  if (!(await lstat(path)).isFile()) return;
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    if (!(await file.stat()).isFile()) return;
    const buffer = Buffer.alloc(64 * 1024);
    const { bytesRead } = await file.read(buffer);
    return buffer.toString("utf8", 0, bytesRead);
  } finally {
    await file.close();
  }
};

interface Highlight {
  summary: string;
  date?: string;
}

export const readReleaseNotes = async (source: string, version: string | null) => {
  if (!version) return [];
  const markdown = await readChangelog(join(source, "CHANGELOG.md")).catch(() => undefined);
  if (!markdown) return [];

  return findNotes(markdown, version);
};

const findNotes = (markdown: string, version: string) => {
  const entries: Highlight[] = [];
  let current = false;
  let date: string | undefined;
  for (const line of markdown.split(/\r?\n/)) {
    if (/^##\s/.test(line)) {
      if (current) break;
      current = /^##\s+\[?v?([^\s\]]+)/.exec(line)?.[1] === version;
      if (current) date = /\b\d{4}-\d{2}-\d{2}\b/.exec(line)?.[0];
      continue;
    }
    if (!current) continue;
    date ??= /^_?(\d{4}-\d{2}-\d{2})_?$/.exec(line)?.[1];
    const note = /^[-*]\s+(?:[a-f0-9]{7,40}:\s*)?(.+)/i.exec(line)?.[1];
    if (!note || /^Updated dependencies\b/i.test(note)) continue;
    const summary = note
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replaceAll("**", "")
      .replaceAll("`", "")
      .trim();
    if (summary) entries.push({ summary: summary.length > 200 ? `${summary.slice(0, 197)}…` : summary, date });
  }
  return entries;
};

// A platform change can be present in several packages. Prefer a note specific to each one.
export const selectHighlights = (releases: Highlight[][]) => {
  const counts = new Map<string, number>();
  for (const entries of releases) {
    for (const { summary } of entries) counts.set(summary, (counts.get(summary) ?? 0) + 1);
  }
  return releases.map((entries) => entries.find(({ summary }) => counts.get(summary) === 1) ?? entries.at(0));
};
