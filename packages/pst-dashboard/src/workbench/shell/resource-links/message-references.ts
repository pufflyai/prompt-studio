import { defaultPageResourceCodec, type ResourceRef, resourceKey } from "@pstdio/sdk/extensions";
import { markdownLiteralRanges } from "@pstdio/ui";
import { parseResourceLink } from "pst-api-contracts";
import type { ResourceLinksService } from "./resource-links-types";

// Activity exports emphasis around a pick and escapes a line-start hash.
// Keep the delimiters outside the match so offsets point at the reference.
const mention = /(?<=^|[\s(])#([\p{L}\p{N}_-]+)/gu;
const markdownMention = /(?<=(?:^|[\s(])\*{0,3})\\?#((?:[\p{L}\p{N}_-]|\\_)+)/gu;

export const referenceOccurrences = (text: string, markdown = false) => {
  const count = new Map<string, number>();
  const occurrences = [];
  if (!text.includes("#")) return [];
  // Only bypass Markdown for a simple line of prose. The renderer owns all delimiter rules.
  const plain = /^(?! {4})[\p{L}\p{N} #.,!?():_-]+$/u.test(text);
  const ranges = plain ? [] : markdownLiteralRanges(text, !markdown);
  let i = 0;
  for (const match of text.matchAll(markdown ? markdownMention : mention)) {
    const offset = match.index;
    while (i < ranges.length && ranges[i]!.end <= offset) i++;
    if (ranges[i] && ranges[i]!.start <= offset) continue;
    const label = match[1]!.replaceAll("\\_", "_");
    const hashOffset = offset + match[0].indexOf("#");
    const name = label.toLowerCase();
    const ordinal = count.get(name) ?? 0;
    count.set(name, ordinal + 1);
    occurrences.push({ name, label, key: `${name}:${ordinal}`, offset, hashOffset, end: offset + match[0].length });
  }
  return occurrences;
};

// Queue snapshots carry the submitted Markdown. Project only complete,
// same-project references that can round-trip through the plain-text editor.
export const editableReferenceText = (prompt: string, projectId: string) => {
  const links = new Map<number, string>();
  if (!prompt.includes("[#")) return { text: prompt, selections: {} };
  let text = "";
  let cursor = 0;
  for (const { start: offset, end, type } of markdownLiteralRanges(prompt, true)) {
    if (type !== "link") continue;
    const literal = prompt.slice(offset, end);
    const match = /^\[(#[-\p{L}\p{N}_]+)\]\((pst(?:dio)?:\/\/extension-resource\/[^\s)]+)\)$/u.exec(literal);
    if (!match || (offset && !/[\s(]/.test(prompt[offset - 1]!)) || /^[\p{L}\p{N}_-]/u.test(prompt.slice(end, end + 2)))
      continue;
    const [, alias, uri] = match;
    const ref = parseResourceLink(uri!);
    if (!ref?.extensionId || ref.projectId !== projectId) continue;
    text += prompt.slice(cursor, offset);
    links.set(text.length, uri!);
    text += alias!;
    cursor = end;
  }
  text += prompt.slice(cursor);
  const selections: Record<string, string> = {};
  if (links.size)
    for (const { offset, key } of referenceOccurrences(text)) {
      const uri = links.get(offset);
      if (uri) selections[key] = uri;
    }
  return { text, selections };
};

// A typed shorthand is safe to bind only after every provider has finished. A picker
// selection already has an identity and never incurs these continuation requests.
const uniqueShorthand = async (name: string, search: ResourceLinksService["search"]) => {
  let match: ResourceRef | undefined;
  let cursors: Map<string, string> | undefined;
  const seen = new Set<string>();
  const signal = AbortSignal.timeout(5000);
  do {
    signal.throwIfAborted();
    const next = new Map<string, string>();
    const candidates = await search(name, signal, { cursors, next, requireComplete: true });
    for (const { resource } of candidates) {
      if (resource.shorthand?.toLowerCase() !== name) continue;
      if (match && resourceKey(resource) !== resourceKey(match)) return;
      match = resource;
    }
    const key = JSON.stringify([...next]);
    if (seen.has(key)) return;
    seen.add(key);
    cursors = next;
  } while (cursors.size);
  signal.throwIfAborted();
  return match;
};

export const prepareReferences = async (
  text: string,
  search: ResourceLinksService["search"],
  selections: ReadonlyMap<string, ResourceRef> = new Map(),
  markdown = false,
) => {
  // A picked alias belongs to one occurrence. Repeated typed tokens still require a unique shorthand.
  const occurrences = referenceOccurrences(text, markdown);
  const names = new Set<string>();
  for (const { name, key } of occurrences) if (!selections.has(key)) names.add(name);
  const resolved = new Map<string, ResourceRef>();
  // Limit concurrent provider queries even for pasted text.
  const remaining = names.values();
  const resolve = async () => {
    for (const name of remaining) {
      const match = await uniqueShorthand(name, search).catch(() => undefined);
      if (match) resolved.set(name, match);
    }
  };
  await Promise.all(Array.from({ length: Math.min(names.size, 3) }, resolve));
  const targets = new Map<string, ResourceRef>();
  let body = "";
  let cursor = 0;
  for (const { name, label, key, offset, end } of occurrences) {
    const ref = selections.get(key) ?? resolved.get(name);
    if (!ref) continue;
    targets.set(resourceKey(ref), ref);
    const uri = defaultPageResourceCodec.toUri(ref).replaceAll("(", "%28").replaceAll(")", "%29");
    body += `${text.slice(cursor, offset)}[#${label}](${uri})`;
    cursor = end;
  }
  return { text: body + text.slice(cursor), targets: [...targets.values()] };
};

export const linkReferences = async (
  service: Pick<ResourceLinksService, "add" | "list">,
  source: ResourceRef,
  targets: ResourceRef[],
) => {
  const missing = new Map(
    targets
      .filter((target) => target.projectId === source.projectId && resourceKey(target) !== resourceKey(source))
      .map((target) => [resourceKey(target), target]),
  );
  if (!missing.size) return;
  let cursor: string | undefined;
  do {
    const page = await service.list({ resource: source, direction: "outgoing", cursor, limit: 100 });
    for (const edge of page.items) {
      missing.delete(resourceKey(edge.target));
    }
    cursor = page.nextCursor;
  } while (cursor && missing.size);
  const additions = [...missing.values()];
  for (let i = 0; i < additions.length; i += 100)
    await service.add(source, additions.slice(i, i + 100), { preserveExisting: true });
};
