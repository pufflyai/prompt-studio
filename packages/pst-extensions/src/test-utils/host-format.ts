import {
  type CommandDefinition,
  defineResourceKind as defineSdkResourceKind,
  type ExtensionDefinition,
  type LegacyCommandMenus,
  type LegacyResourceMenus,
  type LegacyViewMenus,
  type PageContribution,
  type PageSlotRef,
  type ResourceKindDefinition,
  type SlotRef,
  type ViewContribution,
} from "@pstdio/sdk/extensions";

/** Definitions as the host receives them: what the SDK builds, and what installed extensions still declare. */
export const defineView = <const Id extends string>(view: Omit<ViewContribution, "ref"> & { id: Id }) => ({
  ...view,
  ref: { kind: "view" as const, id: view.id },
});

export const definePage = (page: Omit<PageContribution, "ref" | "panels">) => {
  const ref = { kind: "page" as const, id: page.id };
  const panels: Record<string, PageSlotRef> = Object.fromEntries(
    page.slots.map((slot) => [slot.id, { kind: "page-slot" as const, page: ref, id: slot.id }]),
  );
  return { ...page, ref, panels };
};

export const defineExtension = <const Definition extends ExtensionDefinition & LegacyViewMenus>(
  definition: Definition,
) => definition;

export const defineMenuCommand = (command: Omit<CommandDefinition, "ref"> & LegacyCommandMenus) => ({
  ...command,
  ref: { kind: "command" as const, id: command.id },
});

export const defineMenuResourceKind = (kind: Omit<ResourceKindDefinition, "ref"> & LegacyResourceMenus) =>
  defineSdkResourceKind(kind);

export const menuSlotRef = (kind: { id: string; extensionId?: string }, slotId: string): SlotRef<object, "menu"> => ({
  id: `${kind.extensionId ? `${kind.extensionId}.resource-kind.` : ""}${kind.id}.${slotId}`,
  kind: "menu",
});
