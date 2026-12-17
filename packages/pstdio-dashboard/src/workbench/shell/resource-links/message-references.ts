import { defaultPageResourceCodec, type ResourceRef, resourceKey } from "@pstdio/sdk/extensions";
import type { ResourceLinksService } from "./resource-links-types";

// Keep code samples and existing Markdown links intact. A URL fragment isn't a mention.
// Inline code can contain shorter runs of backticks. Only an equal-length run closes the span.
const tokens =
  /(?<![^\r\n])(?: {4}| {0,3}\t)[^\r\n]*|(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)|```[\s\S]*$|~~~[\s\S]*?(?:~~~|$)|\[[^[\]\n]*\]\([^[\n)]*\)|(?:^|(?<=[\s(]))#([\p{L}\p{N}_-]+)/gu;

export const referenceOccurrences = (text: string) => {
  const count = new Map<string, number>();
  return [...text.matchAll(tokens)]
    .filter((match) => match[2])
    .map((match) => {
      const name = match[2]!.toLowerCase();
      const ordinal = count.get(name) ?? 0;
      count.set(name, ordinal + 1);
      return { name, key: `${name}:${ordinal}`, offset: match.index };
    });
};

export const prepareReferences = async (
  text: string,
  search: ResourceLinksService["search"],
  selections: ReadonlyMap<string, ResourceRef> = new Map(),
) => {
  // A picked alias belongs to one occurrence. Repeated typed tokens still require a unique shorthand.
  const picked = new Map<number, ResourceRef>();
  const names = new Set<string>();
  for (const { name, key, offset } of referenceOccurrences(text)) {
    const ref = selections.get(key);
    if (ref) picked.set(offset, ref);
    else names.add(name);
  }
  const resolved = new Map<string, ResourceRef>();
  // Limit concurrent provider queries even for pasted text.
  const remaining = names.values();
  const resolve = async () => {
    for (const name of remaining) {
      const candidates = await search(name).catch(() => []);
      const exact = candidates.filter(({ resource }) => resource.shorthand?.toLowerCase() === name);
      if (exact.length === 1) resolved.set(name, exact[0]!.resource);
    }
  };
  await Promise.all(Array.from({ length: Math.min(names.size, 3) }, resolve));
  const targets = new Map<string, ResourceRef>();
  const body = text.replace(tokens, (literal, _ticks: string | undefined, name: string | undefined, offset: number) => {
    const ref = picked.get(offset) ?? (name && resolved.get(name.toLowerCase()));
    if (!ref) return literal;
    targets.set(resourceKey(ref), ref);
    const uri = defaultPageResourceCodec.toUri(ref).replaceAll("(", "%28").replaceAll(")", "%29");
    return `[${literal}](${uri})`;
  });
  return { text: body, targets: [...targets.values()] };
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
