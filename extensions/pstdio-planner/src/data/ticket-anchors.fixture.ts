import type {
  ExtensionStorageApi,
  RecordsResourcesApi,
  ResourceAnchor,
  ResourceAnchorQuery,
  ResourceRef,
} from "@pstdio/sdk/extensions";

type Link = { source: ResourceRef; target: ResourceAnchor };
const fixtureLinks = new WeakMap<ExtensionStorageApi, Link[]>();
const matches = (a: ResourceRef, b: ResourceRef) =>
  a.type === b.type &&
  a.id === b.id &&
  (!a.extensionId || !b.extensionId || a.extensionId === b.extensionId) &&
  (!a.projectId || !b.projectId || a.projectId === b.projectId);

const page = <T>(values: T[], { cursor, limit = 100 }: { cursor?: string; limit?: number }) => {
  const start = Number(cursor ?? 0);
  return {
    items: values.slice(start, start + limit),
    nextCursor: start + limit < values.length ? String(start + limit) : null,
  };
};

type Links = Pick<
  RecordsResourcesApi,
  "addAnchors" | "removeAnchors" | "queryRelated" | "queryAnchors" | "queryAnchorsMany" | "listAnchors"
>;
// Fixture inputs are explicit directed links. They stay separate from the
// workspace display records and survive command-context changes in a test.
export const ticketAnchors = (storage: ExtensionStorageApi) => {
  const links = fixtureLinks.get(storage) ?? [];
  fixtureLinks.set(storage, links);
  const select = (resources: ResourceRef[], input: Omit<ResourceAnchorQuery, "resource">) =>
    links.filter(
      ({ source, target }) =>
        (!input.role || input.role === target.role) &&
        resources.some(
          (ref) =>
            (input.direction !== "incoming" && matches(source, ref)) ||
            (input.direction !== "outgoing" && matches(target, ref)),
        ),
    );
  const api: Links = {
    async addAnchors(source, anchors) {
      for (const target of anchors) {
        if (
          !links.some(
            (link) => matches(link.source, source) && matches(link.target, target) && link.target.role === target.role,
          )
        )
          links.push({ source, target });
      }
    },
    async removeAnchors(source, refs) {
      for (let i = links.length - 1; i >= 0; i--) {
        const link = links[i]!;
        if (matches(link.source, source) && refs.some((ref) => matches(ref, link.target))) links.splice(i, 1);
      }
    },
    async queryAnchors(input) {
      return page(select([input.resource], input), input);
    },
    async queryAnchorsMany(input) {
      return page(select(input.resources, input), input);
    },
    async listAnchors(input) {
      const result = await api.queryAnchors(input);
      return { ...result, nextCursor: result.nextCursor ?? undefined };
    },
    async queryRelated(input) {
      const related = new Map<string, ResourceRef>();
      for (const { source, target } of select(input.resources, input)) {
        const ref = input.resources.some((item) => matches(item, source)) ? target : source;
        if (
          (input.kind && input.kind !== ref.type) ||
          (input.owner && input.owner !== ref.extensionId) ||
          input.excludeKinds?.includes(ref.type)
        )
          continue;
        related.set(JSON.stringify([ref.projectId, ref.extensionId, ref.type, ref.id]), ref);
      }
      return page([...related.values()], input);
    },
  };
  return api;
};
