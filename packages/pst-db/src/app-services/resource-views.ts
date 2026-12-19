import type { LocalResourceKind, LocalResourceLinks } from "./local-resource-links";

type Methods = Record<string, (...args: never[]) => unknown>;
const childFields = ["session", "workspace", "record", "rows", "items", "sessionSources", "workspaceSources"];
export const enrichLocalResource = async <T>(
  kind: LocalResourceKind,
  links: LocalResourceLinks,
  value: T,
  options: { includeIncoming?: boolean } = {},
): Promise<T> => {
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    const result = [];
    for (let offset = 0; offset < value.length; offset += 32)
      result.push(
        ...(await Promise.all(
          value.slice(offset, offset + 32).map((row) => enrichLocalResource(kind, links, row, options)),
        )),
      );
    return result as T;
  }
  const row = value as Record<string, unknown>;
  if (typeof row.id === "string" && "anchors_json" in row) {
    const rowKind = "workspace_shorthand" in row ? "workspace" : kind;
    // Projectless entities have no records-space destination in this rollout.
    const anchors =
      typeof row.project_id === "string" ? await links.readAnchors(rowKind, row.project_id, row.id, options) : [];
    return { ...row, anchors_json: anchors } as T;
  }
  const result = { ...row };
  for (const field of childFields)
    if (row[field]) result[field] = await enrichLocalResource(kind, links, row[field], options);
  return result as T;
};

export const withLocalResourceViews = <T extends Methods>(
  kind: LocalResourceKind,
  links: LocalResourceLinks,
  methods: T,
  admit?: <R>(name: string, args: unknown[], run: () => Promise<R>) => Promise<R>,
) =>
  Object.fromEntries(
    Object.entries(methods).map(([name, method]) => [
      name,
      async (...args: never[]) => {
        const run = async () => {
          const options = args[name === "query" ? 2 : 1] as { includeIncomingAnchors?: boolean } | undefined;
          return enrichLocalResource(kind, links, await method(...args), {
            includeIncoming: options?.includeIncomingAnchors,
          });
        };
        return admit ? admit(name, args, run) : run();
      },
    ]),
  ) as unknown as { [K in keyof T]: (...args: Parameters<T[K]>) => Promise<Awaited<ReturnType<T[K]>>> };
