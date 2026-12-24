import { canonicalExtensionId } from "pst-api-contracts/extension-host";
import { sessionBrowserId, viewDataEvents } from "pst-api-contracts/extension-kernel";
import type { ExtensionRuntime } from "./types/runtime";
import { refreshEventIds } from "./workbench/metadata/workbench-extension-metadata-normalizers";

// Core owns the legacy session identity. Only its built-in Sessions delegate may attest to its reads.
const sessions = {
  extensionId: "pstdio",
  type: "session",
  provider: sessionBrowserId,
  heads: "change-heads",
  read: "read-change",
  refreshEvents: [viewDataEvents.sessionsChanged.id],
};

export const navigationChangeProvider = (runtime: ExtensionRuntime, itemId: string) => {
  // Navigation items and native status bar items share the unseen activity declaration.
  const item =
    runtime.navigationItems.find((candidate) => candidate.id === itemId) ??
    runtime.statusBarItems.find((candidate) => candidate.id === itemId);
  const activity = item?.contribution.activity;
  if (!item || !activity) return undefined;
  const owner = item.extensionId;
  const commandOwner = canonicalExtensionId(activity.browseHeads.extensionId ?? owner);
  if (commandOwner !== owner) return undefined;
  const browseHeads = `${owner}.command.${activity.browseHeads.id}`;
  const command = runtime.commands.find((candidate) => candidate.id === browseHeads);
  if (
    command?.readOnly !== true ||
    command.mutating ||
    command.stream ||
    command.confirmation ||
    command.resourceMutation ||
    command.copyResultToClipboard
  )
    return undefined;
  const resourceOwner = canonicalExtensionId(activity.resourceKind.extensionId ?? owner);
  const resource = resourceChangeProviders(runtime).find(
    ({ extensionId, type, provider }) =>
      extensionId === resourceOwner && type === activity.resourceKind.id && provider === owner,
  );
  if (!resource) return undefined;
  return {
    ...resource,
    browseHeads,
    refreshEvents: refreshEventIds(activity.refreshEvents, owner) ?? resource.refreshEvents,
    refreshFields: activity.refreshFields ? [...activity.refreshFields] : undefined,
  };
};

export const resourceChangeProviders = (runtime: ExtensionRuntime) => {
  const commands = new Set(runtime.commands.map((c) => c.id));
  const kinds = runtime.resourceKinds.flatMap((k) => {
    const changes = k.contribution.changes;
    if (!changes || [changes.heads, changes.read].some((ref) => ref.extensionId && ref.extensionId !== k.extensionId))
      return [];
    return [
      {
        extensionId: k.extensionId,
        type: k.localId,
        provider: k.extensionId,
        heads: changes.heads.id,
        read: changes.read.id,
        refreshEvents: refreshEventIds(changes.refreshEvents, k.extensionId) ?? [],
      },
    ];
  });
  return [...kinds, sessions].flatMap((k) => {
    const heads = `${k.provider}.command.${k.heads}`;
    const read = `${k.provider}.command.${k.read}`;
    return commands.has(heads) && commands.has(read) ? [{ ...k, heads, read }] : [];
  });
};
