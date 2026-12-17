// A Markdown link to a Prompt Studio page, such as a Supervisor reply's ticket link. The label may
// hold code, the destination may be in angle brackets, and an optional title follows it.
const pageLink =
  /\[((?:\\.|`[^`\n]*`|[^\]\\\n])*)\]\(\s*(?:<(\/projects\/[^>\s]+)>|(\/projects\/[^)\s]+))(?:\s+(?:"[^"\n]*"|'[^'\n]*'|\([^)\n]*\)))?\s*\)/g;
const fence = /^ {0,3}(`{3,}|~{3,})/;

// Fenced code blocks and inline code spans, which keep their text exactly.
const codeRanges = (markdown: string) => {
  const ranges: [number, number][] = [];
  let offset = 0;
  let open: { marker: string; start: number } | undefined;
  for (const line of markdown.split("\n")) {
    const end = offset + line.length + 1;
    const marker = fence.exec(line)?.[1];
    if (open) {
      if (marker?.[0] === open.marker[0] && marker.length >= open.marker.length && !line.slice(marker.length).trim()) {
        ranges.push([open.start, end]);
        open = undefined;
      }
    } else if (marker && !(marker[0] === "`" && line.slice(line.indexOf(marker) + marker.length).includes("`"))) {
      open = { marker, start: offset };
    }
    offset = end;
  }
  if (open) ranges.push([open.start, markdown.length]);
  const inFence = (index: number) => ranges.some(([start, stop]) => index >= start && index < stop);
  for (const span of markdown.matchAll(/(`+)[^`]*?\1(?!`)/g)) {
    if (!inFence(span.index)) ranges.push([span.index, span.index + span[0].length]);
  }
  return ranges;
};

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
const resourceLink = (path: string) => {
  try {
    const url = new URL(path, "http://dashboard.local");
    const projectId = decode(url.pathname.split("/")[2] ?? "");
    const resources = url.searchParams.getAll("resource");
    if (!projectId || resources.length !== 1) return;
    const match = /^pst:\/\/extension-resource\/([^/?#]+)\/([^/?#]+)(?:\?([^#]*))?$/i.exec(resources[0]!);
    if (!match) return;
    const [type, id] = [decode(match[1]!), decode(match[2]!)];
    const params = new URLSearchParams(match[3] ?? "");
    const keys = [...params.keys()];
    if (!type || !id || keys.some((key) => key !== "extensionId" && key !== "projectId")) return;
    if (new Set(keys).size !== keys.length) return;
    const extensionId = params.get("extensionId");
    const linked = params.get("projectId");
    if (!extensionId?.trim() || /\p{Cc}/u.test(extensionId) || (linked !== null && linked !== projectId)) return;
    const query = new URLSearchParams({ extensionId, projectId });
    return `pst://extension-resource/${encodeURIComponent(type)}/${encodeURIComponent(id)}?${query}`;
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
export const slackLinks = (markdown: string) => {
  if (!markdown.includes("](")) return markdown;
  const code = codeRanges(markdown);
  const inCode = (index: number) => code.some(([start, end]) => index >= start && index < end);
  return markdown.replace(pageLink, (link, label: string, angled?: string, bare?: string, offset = 0) => {
    if (inCode(offset)) return link;
    const href = resourceLink((angled ?? bare)!);
    return href ? `[${label}](${href})` : label;
  });
};
