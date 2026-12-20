// A Markdown link to a Prompt Studio page, such as a Supervisor reply's ticket link. The label may
// hold code, the destination may be in angle brackets, and an optional title follows it.
const pageLink =
  /\[((?:\\.|`[^`\n]*`|[^\]\\\n])*)\]\(\s*(?:<(\/projects\/[^>\s]+)>|(\/projects\/[^)\s]+))(?:\s+(?:"[^"\n]*"|'[^'\n]*'|\([^)\n]*\)))?\s*\)/g;
const fenceLine = /^( {0,3})(`{3,}|~{3,})(.*)$/;

interface Fence {
  /** Where the opening line starts and where the block ends, after its closing line. */
  start: number;
  end: number;
  /** Where the block's content starts, after the opening line, and where its closing line starts. */
  body: number;
  close: number;
  opening: string;
  marker: string;
}

/** Fenced code blocks, opened by ``` or ~~~ and closed by the same marker, at least as long. */
export const fencedBlocks = (markdown: string) => {
  const blocks: Fence[] = [];
  let offset = 0;
  let open: Omit<Fence, "end" | "close"> | undefined;
  for (const line of markdown.split("\n")) {
    const end = offset + line.length + 1;
    const [, , marker, rest = ""] = fenceLine.exec(line) ?? [];
    if (open) {
      if (marker?.[0] === open.marker[0] && marker.length >= open.marker.length && !rest.trim()) {
        blocks.push({ ...open, close: offset, end: Math.min(end, markdown.length) });
        open = undefined;
      }
    } else if (marker && !(marker[0] === "`" && rest.includes("`"))) {
      open = { start: offset, body: Math.min(end, markdown.length), opening: line, marker };
    }
    offset = end;
  }
  if (open) blocks.push({ ...open, close: markdown.length, end: markdown.length });
  return blocks;
};

// Fenced code blocks and inline code spans, which keep their text exactly. As in CommonMark, a span
// opened by a run of backticks closes at the next run of the same length, so it may hold shorter runs.
const codeRanges = (markdown: string) => {
  const ranges: [number, number][] = fencedBlocks(markdown).map(({ start, end }) => [start, end]);
  const inFence = (index: number) => ranges.some(([start, stop]) => index >= start && index < stop);
  const runs = [...markdown.matchAll(/`+/g)].filter(({ index }) => !inFence(index));
  for (let open = 0; open < runs.length; open++) {
    const length = runs[open]![0].length;
    const close = runs.findIndex((run, index) => index > open && run[0].length === length);
    if (close < 0) continue;
    ranges.push([runs[open]!.index, runs[close]!.index + length]);
    open = close;
  }
  return ranges;
};

// A rewritten link, which opens the desktop app.
const slackLink = /\[((?:\\.|`[^`\n]*`|[^\]\\\n])*)\]\(pst:\/\/extension-resource\/[^)\s]+\)/g;
const legacyLink = /\[((?:\\.|`[^`\n]*`|[^\]\\\n])*)\]\(pstdio:(\/\/extension-resource\/[^)\s]+)\)/gi;

const linkSpans = (markdown: string, pattern: RegExp) => {
  const code = codeRanges(markdown);
  return [...markdown.matchAll(pattern)]
    .filter(({ index }) => !code.some(([start, end]) => index >= start && index < end))
    .map(({ index, 0: link }): [number, number] => [index, index + link.length]);
};

/** Rewritten Prompt Studio links outside code, which a split must keep whole. */
export const slackLinkSpans = (markdown: string) => linkSpans(markdown, slackLink);

const decode = (value: string) => {
  try {
    const decoded = decodeURIComponent(value);
    return decoded.trim() && !/\p{Cc}/u.test(decoded) ? decoded : undefined;
  } catch {
    return;
  }
};

// The pst:// link a page path carries, in the form the desktop app accepts: one type and id, one
// extension, and the path's project. Anything ambiguous, mismatched or extra returns undefined so
// Slack never opens the wrong resource.
const resourceLink = (path: string, previous: boolean) => {
  try {
    const url = new URL(path, "http://dashboard.local");
    const projectId = decode(url.pathname.split("/")[2] ?? "");
    const resources = url.searchParams.getAll("resource");
    if (!projectId || resources.length !== 1) return;
    if (previous && !/^pst:/i.test(resources[0]!)) return;
    const match = /^pst(?:dio)?:\/\/extension-resource\/([^/?#]+)\/([^/?#]+)(?:\?([^#]*))?$/i.exec(resources[0]!);
    if (!match) return;
    const [type, id] = [decode(match[1]!), decode(match[2]!)];
    const params = new URLSearchParams(match[3] ?? "");
    const keys = [...params.keys()];
    if (!type || !id || keys.some((key) => key !== "extensionId" && key !== "projectId")) return;
    if (new Set(keys).size !== keys.length) return;
    const extensionId = params.get("extensionId");
    const linked = params.get("projectId");
    if (!extensionId?.trim() || /\p{Cc}/u.test(extensionId) || (linked !== null && linked !== projectId)) return;
    // URL parsing resolves "." and ".." path segments, so the desktop app would read another resource.
    if ([type, id].some((value) => value === "." || value === "..")) return;
    const query = new URLSearchParams({ extensionId, projectId });
    const href = `pst://extension-resource/${encodeURIComponent(type)}/${encodeURIComponent(id)}?${query}`;
    const [readType, readId, ...rest] = new URL(href).pathname.slice(1).split("/");
    if (rest.length || decode(readType ?? "") !== type || decode(readId ?? "") !== id) return;
    return href;
  } catch {
    return;
  }
};

/**
 * Slack cannot open dashboard paths: they are relative and the dashboard origin is a
 * per-machine address. Rewrite page links that carry a resource to its pst:// link, which
 * opens the desktop app there. Other page links keep their text without a broken link.
 * Code keeps its text exactly.
 */
export const slackLinks = (markdown: string, previous = false) => {
  if (!markdown.includes("](")) return markdown;
  // The earlier Channels build left direct legacy links untouched and reduced legacy page links
  // to labels. Reproduce both choices when matching an in-flight reply to its saved receipts.
  if (!previous && /pstdio:/i.test(markdown)) {
    const direct = new Set(linkSpans(markdown, legacyLink).map(([start]) => start));
    markdown = markdown.replace(legacyLink, (link, label: string, destination: string, offset: number) =>
      direct.has(offset) ? `[${label}](pst:${destination})` : link,
    );
  }
  const links = new Set(linkSpans(markdown, pageLink).map(([start]) => start));
  return markdown.replace(pageLink, (link, label: string, angled?: string, bare?: string, offset = 0) => {
    if (!links.has(offset)) return link;
    const href = resourceLink((angled ?? bare)!, previous);
    return href ? `[${label}](${href})` : label;
  });
};
