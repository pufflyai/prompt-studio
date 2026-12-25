import type { ResourceAnchor } from "pst-api-contracts/extension-kernel";
import type { HistorySourceOwner } from "pst-db/sqlite";
import type { Json } from "pstdio-records";
import { anchorKey, linkFlags, linkObject } from "../links-state";
import { isPrivateHostAnchor } from "../links-types";
import { historyBindingDevice } from "./relations-device";
import { hostEndpoint } from "./relations-host";
import type { HistoryIncoming } from "./relations-incoming";
import type { HistoryLinkOwnership } from "./relations-owner";
import { historyLinksIn, historyResource, historyTarget } from "./relations-state";
import type { HistoryLinkBinding, HistoryLinkSource, HistoryRelationInput } from "./relations-types";

export const historySourceResource = (
  input: HistoryRelationInput,
  ownership: HistoryLinkOwnership,
  bound: HistoryLinkBinding,
) => {
  const resource = {
    ...historyResource(bound.source, bound.row),
    ...(bound.source.deviceId !== input.deviceId && { device: historyBindingDevice(input, ownership, bound) }),
  };
  if (bound.source.deviceId !== input.deviceId) return resource;
  const row = ownership.sourceRow(bound.source);
  if (!row) return resource;
  const label = "title" in row ? row.title : row.name;
  return {
    ...resource,
    label,
    ...("workspace_shorthand" in row && { shorthand: row.workspace_shorthand }),
  };
};

const requestedDirection = (
  target: ResourceAnchor,
  value: Json,
  options: { incomingOnly?: boolean; includeIncoming?: boolean },
) => {
  if (!isPrivateHostAnchor(target)) return !options.incomingOnly;
  const flags = linkFlags(value);
  return (
    (!options.incomingOnly && flags.fromItem) || ((options.incomingOnly || options.includeIncoming) && flags.fromTarget)
  );
};
const hostView = (
  projectId: string,
  target: ResourceAnchor,
  value: Json,
  options: { incomingOnly?: boolean; localView?: boolean },
) => {
  if (options.incomingOnly || !linkFlags(value).fromItem)
    return { ...hostEndpoint(projectId, target), role: target.role };
  if (!options.localView || target.type !== "project") return target;
  const entry = linkObject(value);
  const view = { ...target };
  if (entry?.implicitOwner === true) delete view.extensionId;
  if (entry?.implicitProject === true) delete view.projectId;
  return view;
};

export const createHistoryLinkReads = (
  input: HistoryRelationInput,
  ownership: HistoryLinkOwnership,
  incoming: HistoryIncoming,
) => {
  const readIncoming = async (
    reader: Awaited<ReturnType<HistoryIncoming["forTarget"]>>,
    anchors: Map<string, ResourceAnchor>,
    signal?: AbortSignal,
    owner?: HistorySourceOwner,
  ) => {
    let after: string | undefined;
    do {
      const page = await reader.page({ limit: 200, after });
      for (const { binding, keys } of page.rows) {
        for (const key of keys) {
          const anchor = {
            ...historySourceResource(input, ownership, binding),
            ...(owner && { device: historyBindingDevice(input, ownership, binding) }),
            role: key.slice(0, key.indexOf(":")) as ResourceAnchor["role"],
          };
          anchors.set(anchorKey(anchor), anchor);
        }
      }
      after = page.next ?? undefined;
      signal?.throwIfAborted();
    } while (after);
  };
  const read = async (
    source: HistoryLinkSource,
    options: { incomingOnly?: boolean; includeIncoming?: boolean; signal?: AbortSignal; localView?: boolean } = {},
    owner?: HistorySourceOwner,
  ) => {
    options.signal?.throwIfAborted();
    const anchors = new Map<string, ResourceAnchor>();
    const reader = await incoming.forTarget(source, owner);
    const direct = await reader.direct();
    if (direct) collectDirect(source, direct, options, anchors, owner);
    if (options.includeIncoming || options.incomingOnly) await readIncoming(reader, anchors, options.signal, owner);
    options.signal?.throwIfAborted();
    return [...anchors.values()];
  };
  const collectDirect = (
    source: HistoryLinkSource,
    direct: HistoryLinkBinding,
    options: { incomingOnly?: boolean; includeIncoming?: boolean; localView?: boolean },
    anchors: Map<string, ResourceAnchor>,
    owner?: HistorySourceOwner,
  ) => {
    for (const [key, value] of Object.entries(historyLinksIn(direct.row?.val ?? {}))) {
      const target = historyTarget(source.projectId, key, value);
      if (!target) continue;
      if (!requestedDirection(target, value, options)) continue;
      if (isPrivateHostAnchor(target)) {
        anchors.set(anchorKey(target), hostView(source.projectId, target, value, options));
        continue;
      }
      const deviceId = linkObject(value)?.targetDeviceId;
      if (typeof deviceId !== "string") continue;
      const { device: _storedDevice, ...resource } = target;
      const device = historyBindingDevice(input, ownership, direct, deviceId, target.device?.name ?? deviceId);
      const anchor = { ...resource, ...((owner || deviceId !== input.deviceId) && { device }) };
      anchors.set(anchorKey(anchor), anchor);
    }
  };
  return { read };
};
