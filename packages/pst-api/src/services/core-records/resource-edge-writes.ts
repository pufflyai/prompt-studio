import { isDeepStrictEqual } from "node:util";
import type { ResourceAnchor } from "pst-api-contracts/extension-kernel";
import type { Change, Json } from "pstdio-records";
import { authorChanges } from "../records/author";
import type { SpaceHandle } from "../records/service";
import { itemLinks, linkFlags, linkObject, linkPointer } from "./links-state";
import {
  isHistoryAnchor,
  isLocalResource,
  isPrivateHostAnchor,
  type LocalLinkChange,
  type LocalResource,
  validHostAnchor,
} from "./links-types";
import { logicalEdges, type ResourceEdge, resourceAddress, resourceKey, roles } from "./resource-edge-reader";
import type { EdgeInput } from "./resource-edges";

type Target = LocalResource & ResourceAnchor;
const publicEndpoint = (ref: Target, old?: LocalResource) => {
  if (ref.extensionId === "pstdio")
    return { projectId: ref.projectId, extensionId: ref.extensionId, type: ref.type, id: ref.id };
  const { device: _device, role: _role, ...item } = ref;
  return {
    ...item,
    ...(old?.label && !item.label && { label: old.label }),
    ...(old?.shorthand && !item.shorthand && { shorthand: old.shorthand }),
    ...(old?.icon && !item.icon && { icon: old.icon }),
  };
};

// A local endpoint is always the physical destination. The two logical
// directions may independently occupy the same role and reference.
const pair = (handle: SpaceHandle, source: LocalResource, target: Target) => {
  const reverse = isLocalResource(source);
  const item = reverse ? target : source;
  const other = reverse ? source : target;
  if (
    item.extensionId === "pstdio" ||
    (other.extensionId === "pstdio" && !isLocalResource(other) && other.type !== "file")
  )
    throw new Error("Unsupported host resource link");
  const src = resourceAddress(handle, item);
  const dst = resourceAddress(handle, other);
  const current = roles
    .flatMap((role) => logicalEdges(handle, source.projectId, { src, dst, role }, role))
    .filter(
      (edge) => resourceKey(edge.source) === resourceKey(source) && resourceKey(edge.target) === resourceKey(target),
    );
  return { src, dst, current, reverse, source, target };
};
type Pair = ReturnType<typeof pair>;
const refValue = (edge: ResourceEdge, reverse: boolean, prior: Json | undefined) => {
  if (!reverse && edge.target.extensionId !== "pstdio")
    return { ...linkObject(prior), item: edge.source, target: edge.target, fromItem: true };
  const local = reverse ? edge.source : edge.target;
  const direction = reverse ? "fromTarget" : "fromItem";
  const opposite = reverse ? "fromItem" : "fromTarget";
  return {
    item: reverse ? edge.target : edge.source,
    localTarget: { type: local.type, id: local.id },
    [direction]: true,
    ...(linkFlags(prior)[opposite] && { [opposite]: true }),
  };
};
const addedEdge = ({ source, target, current }: Pair) => {
  const role = target.role ?? "context";
  const old = current.find((edge) => edge.target.role === role) ?? current[0];
  const edge = {
    source: publicEndpoint(source, old?.source),
    target: { ...publicEndpoint(target, old?.target), role },
  };
  return isDeepStrictEqual(edge, old) ? undefined : edge;
};
const plan = (handle: SpaceHandle, changes: Map<string, Change>, entry: Pair, remove: boolean) => {
  const { src, dst, current, reverse, target } = entry;
  const row = handle.store.referenceItem(src);
  if (!row || (!remove && target.extensionId !== "pstdio" && !reverse && !handle.store.referenceItem(dst)))
    throw new Error("Linked item not found");
  const { field, links } = itemLinks(handle, row);
  if (!field) throw new Error("Linked item has no declared reference field");
  const change: Change = changes.get(src) ?? { id: src, kind: row.kind };
  const direction = reverse ? "fromTarget" : "fromItem";
  const opposite = reverse ? "fromItem" : "fromTarget";
  const role = target.role ?? "context";
  for (const prev of current) {
    if (!remove && prev.target.role === role) continue;
    const key = `${prev.target.role}:${dst}`;
    const path = linkPointer(field, key);
    change.unset ??= [];
    change.unset.push(linkFlags(links[key])[opposite] ? `${path}/${direction}` : path);
  }
  const added = remove ? undefined : addedEdge(entry);
  if (added) {
    const key = `${role}:${dst}`;
    change.set ??= {};
    change.set[linkPointer(field, key)] = JSON.parse(JSON.stringify(refValue(added, reverse, links[key])));
  }
  if (change.unset || change.set) changes.set(src, change);
  return added;
};

const deviceKey = (target: ResourceAnchor, deviceId: string) =>
  JSON.stringify([resourceKey(target), target.device?.id ?? deviceId]);
const snapshot = async (input: EdgeInput, source: LocalResource, targets: Target[]) => {
  for (const endpoint of [source, ...targets]) {
    if (isPrivateHostAnchor(endpoint) && !validHostAnchor(endpoint, source.projectId))
      throw new Error("Invalid history project anchor");
  }
  const device = isLocalResource(source);
  if (device) input.history.requireDeviceSource(source);
  const selected = [
    ...new Map(
      targets.map((target) => [
        device && isLocalResource(target) ? deviceKey(target, input.deviceId) : resourceKey(target),
        target,
      ]),
    ).values(),
  ];
  const privateTarget = (target: Target) =>
    device ? isHistoryAnchor(target) : isPrivateHostAnchor(source) && isLocalResource(target);
  const local = selected.filter(privateTarget);
  const shared = selected.filter((target) => !privateTarget(target));
  const handle = await input.open(source.projectId);
  const anchors = device && local.length ? await input.history.readDeviceAnchors(source, false) : [];
  const keys = new Set(local.map((target) => deviceKey(target, input.deviceId)));
  const privateEdges: ResourceEdge[] = anchors
    .filter((anchor) => keys.has(deviceKey(anchor, input.deviceId)))
    .map((anchor) => ({
      source,
      target: { ...anchor, extensionId: "pstdio", projectId: source.projectId, role: anchor.role ?? "context" },
    }));
  if (isPrivateHostAnchor(source)) {
    for (const target of local) {
      input.history.requireDeviceSource(target);
      for (const anchor of await input.history.readDeviceAnchors(target, true)) {
        if (resourceKey(anchor) === resourceKey(source))
          privateEdges.push({ source, target: { ...publicEndpoint(target), role: anchor.role ?? "context" } });
      }
    }
  }
  await handle.store.durable();
  return { handle, local, privateEdges, shared };
};
type Batch = Awaited<ReturnType<typeof snapshot>> & { pairs: Pair[]; current: ResourceEdge[] };
export const createEdgeWrites = (input: EdgeInput) => {
  const run = async <T>(source: LocalResource, targets: Target[], action: (batch: Batch) => T | Promise<T>) => {
    if (targets.length > 100) throw new Error("At most 100 anchors per operation");
    if (targets.some((target) => target.projectId !== source.projectId))
      throw new Error("Resource belongs to another project");
    return input.admission.run(source.projectId, async () => {
      const batch = await snapshot(input, source, targets);
      const pairs = batch.shared.map((target) => pair(batch.handle, source, target));
      return action({ ...batch, pairs, current: [...batch.privateEdges, ...pairs.flatMap((entry) => entry.current)] });
    });
  };
  const applyPrivate = async (source: LocalResource, pending: Target[], operation: "add" | "remove") => {
    const added: LocalLinkChange[] = [];
    if (isPrivateHostAnchor(source)) {
      for (const target of pending) {
        added.push(
          ...(await input.history.fromHost(
            publicEndpoint(target),
            { ...source, role: target.role },
            operation === "remove" ? "remove" : "upsert",
          )),
        );
      }
      return added;
    }
    const mutate = operation === "remove" ? input.history.links.remove : input.history.upsertDeviceAnchors;
    return pending.length ? await mutate(source, pending) : [];
  };
  const apply = async (source: LocalResource, batch: Batch, operation: "add" | "remove", preserve = false) => {
    const { handle, pairs, local, privateEdges } = batch;
    const changes = new Map<string, Change>();
    const added: ResourceEdge[] = [];
    for (const entry of pairs) {
      if ((preserve && entry.current.length) || (operation === "remove" && !entry.current.length)) continue;
      const change = plan(handle, changes, entry, operation === "remove");
      if (change) added.push(change);
    }
    const existing = new Set(privateEdges.map((edge) => deviceKey(edge.target, input.deviceId)));
    const pending = local.filter((target) => !preserve || !existing.has(deviceKey(target, input.deviceId)));
    if (changes.size) {
      authorChanges(handle, [...changes.values()], { actor: "core.links", conditional: true });
      await handle.store.durable();
    }
    const changed = await applyPrivate(source, pending, operation);
    const applied = operation === "remove" ? batch.current : [...added, ...changed];
    // Publish the new source timestamp under the same project admission as the durable edit.
    if (applied.length) input.links.touchSource(source);
    return applied;
  };
  return {
    add: (source: LocalResource, targets: Target[], _details?: undefined, preserve = false) =>
      run(source, targets, (batch) => apply(source, batch, "add", preserve)),
    find: (source: LocalResource, targets: LocalResource[]) => run(source, targets, (batch) => batch.current),
    removeValidated: (source: LocalResource, targets: LocalResource[], validated: ResourceEdge[]) =>
      run(source, targets, (batch) =>
        isDeepStrictEqual(batch.current, validated) ? apply(source, batch, "remove") : null,
      ),
    removeResource: (source: LocalResource) => {
      resourceAddressGuard(source);
      if (isLocalResource(source) && source.device && source.device.id !== input.deviceId)
        throw new Error("Cannot edit another device's history");
      return input.links.removeResource(source);
    },
  };
};
const resourceAddressGuard = (ref: LocalResource) => {
  if (ref.extensionId === "core" || (ref.extensionId === "pstdio" && !isLocalResource(ref) && ref.type !== "file"))
    throw new Error("Unsupported host resource link");
};
