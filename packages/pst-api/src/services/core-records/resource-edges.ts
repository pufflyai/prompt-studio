import type { RelatedResourceQuery, ResourceRole } from "pst-api-contracts/extension-kernel";
import { requestHash } from "../records/identity";
import type { SpaceHandle } from "../records/service";
import type { createHistoryRelations } from "./history/relations";
import {
  type CoreResourceLinks,
  isLocalResource,
  isPrivateHostAnchor,
  type LocalResource,
  validHostAnchor,
} from "./links-types";
import type { createProjectLinkAdmission } from "./project-link-admission";
import { type ResourceEdge, resourceKey, sharedEdges } from "./resource-edge-reader";
import { createEdgeWrites } from "./resource-edge-writes";

type Query = {
  resources: LocalResource[];
  direction?: "outgoing" | "incoming" | "both";
  role?: ResourceRole;
  cursor?: string;
  limit?: number;
};
const pageOf = <T>(limit: number, scope: string, cursor?: string) => {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error("Limit must be between 1 and 100.");
  let after = "";
  if (cursor) {
    let data: unknown;
    try {
      data = JSON.parse(Buffer.from(cursor, "base64url").toString());
    } catch {
      throw new Error("Invalid resource cursor");
    }
    if (!Array.isArray(data) || data[0] !== scope || typeof data[1] !== "string")
      throw new Error("Invalid resource cursor");
    after = data[1];
  }
  // A node may be adjacent to every requested endpoint. Keep a single bounded
  // page of distinct matches while walking each endpoint's indexed references.
  const found = new Map<string, T>();
  let last = "";
  return {
    accept(key: string, value: T) {
      if (key <= after || found.has(key) || (found.size > limit && key >= last)) return;
      found.set(key, value);
      if (key > last) last = key;
      if (found.size > limit + 1) {
        found.delete(last);
        last = "";
        for (const k of found.keys()) if (k > last) last = k;
      }
    },
    result() {
      const keys = [...found.keys()].sort();
      const items = keys.slice(0, limit).map((k) => found.get(k)!);
      const nextCursor =
        keys.length > limit ? Buffer.from(JSON.stringify([scope, keys[limit - 1]])).toString("base64url") : undefined;
      return { items, ...(nextCursor && { nextCursor }) };
    },
  };
};

export interface EdgeInput {
  deviceId: string;
  links: CoreResourceLinks;
  history: ReturnType<typeof createHistoryRelations>;
  open(projectId: string): Promise<SpaceHandle>;
  admission: ReturnType<typeof createProjectLinkAdmission>;
}
const visitHistory = async (
  input: EdgeInput,
  resource: LocalResource,
  direction: Query["direction"] = "outgoing",
  accept: (edge: ResourceEdge) => void,
) => {
  const host = isPrivateHostAnchor(resource);
  if (
    host
      ? !validHostAnchor(resource, resource.projectId)
      : !isLocalResource(resource) || (resource.device && resource.device.id !== input.deviceId)
  )
    return;
  for (const incoming of [false, true]) {
    if (direction !== "both" && incoming !== (direction === "incoming")) continue;
    const anchors = host
      ? input.history.hostAnchors(resource, incoming)
      : await input.history.readDeviceAnchors(resource, incoming);
    for await (const anchor of anchors) {
      const { role = "context", ...ref } = anchor;
      const endpoint = { ...ref, projectId: resource.projectId, extensionId: "pstdio" };
      accept(
        incoming
          ? { source: endpoint, target: { ...resource, role } }
          : { source: resource, target: { ...endpoint, role } },
      );
    }
  }
};
export const createResourceEdges = (input: EdgeInput) => {
  const query = async <T>(
    params: Query & Pick<RelatedResourceQuery, "owner" | "kind" | "excludeKinds">,
    kind: string,
    select: (edge: ResourceEdge, outgoing: boolean) => [string, T] | undefined,
  ) => {
    const { resources, cursor, limit = 50 } = params;
    if (resources.length > 100) throw new Error("Query at most 100 resources.");
    const projectId = resources[0]?.projectId;
    if (resources.some((ref) => ref.projectId !== projectId)) throw new Error("Resource belongs to another project");
    const selected = new Map(resources.map((ref) => [resourceKey(ref), ref]));
    const page = pageOf<T>(
      limit,
      requestHash([
        kind,
        projectId ?? null,
        [...selected.keys()].sort(),
        params.role ?? null,
        params.direction ?? "outgoing",
        params.kind ?? null,
        params.owner ?? null,
        params.excludeKinds ?? null,
      ]),
      cursor,
    );
    if (!projectId) return page.result();
    return input.admission.run(projectId, async () => {
      const handle = await input.open(projectId);
      await handle.store.durable();
      for (const [key, resource] of selected) {
        const accept = (edge: ResourceEdge) => {
          if (params.role && params.role !== edge.target.role) return;
          const outgoing = resourceKey(edge.source) === key;
          const incoming = resourceKey(edge.target) === key;
          if (
            !(outgoing && params.direction !== "incoming") &&
            !(incoming && params.direction && params.direction !== "outgoing")
          )
            return;
          const match = select(edge, outgoing);
          if (match) page.accept(...match);
        };
        for (const edge of sharedEdges(handle, resource, params.role)) accept(edge);
        if (kind === "links") await visitHistory(input, resource, params.direction, accept);
      }
      return page.result();
    });
  };
  const listMany = (params: Query) =>
    query<ResourceEdge>(params, "links", (edge) => [
      JSON.stringify([resourceKey(edge.source), resourceKey(edge.target), edge.target.role]),
      edge,
    ]);
  return {
    ...createEdgeWrites(input),
    listMany,
    list: ({ resource, ...options }: Omit<Query, "resources"> & { resource: LocalResource }) =>
      listMany({ ...options, resources: [resource] }),
    async related(params: RelatedResourceQuery & { resources: LocalResource[] }) {
      const page = await query<LocalResource>(
        { ...params, limit: params.limit ?? 100 },
        "related",
        (edge, outgoing) => {
          const { role: _role, ...target } = edge.target;
          const ref = outgoing ? target : edge.source;
          if (
            (params.kind && ref.type !== params.kind) ||
            (params.owner && ref.extensionId !== params.owner) ||
            params.excludeKinds?.includes(ref.type)
          )
            return;
          return [resourceKey(ref), ref];
        },
      );
      return { ...page, nextCursor: page.nextCursor ?? null };
    },
  };
};
