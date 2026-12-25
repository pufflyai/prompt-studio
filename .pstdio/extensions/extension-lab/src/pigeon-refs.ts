import {
  type ExtensionContextBase,
  type NavigationTarget,
  type NavigationTargetPanel,
  qualifyRef,
} from "@pstdio/sdk/extensions";
import type { PigeonMessage } from "./apps/pigeon-messages";

type Scope = Pick<ExtensionContextBase, "extensionId" | "projectId">;

export const pigeonHomePage = { kind: "page", id: "pigeon" } as const;
export const pigeonReader = qualifyRef("pstdio.extension-lab", {
  kind: "page-slot",
  page: { kind: "page", id: "pigeon" },
  id: "reader",
});
export const pigeonComposer = { kind: "page-slot", page: pigeonHomePage, id: "composer" } as const;
export const pigeonThreadKind = { kind: "resource-kind", id: "pigeon.thread" } as const;
export const pigeonDraftKind = { kind: "resource-kind", id: "pigeon.draft" } as const;

/** The message's state travels as metadata, so Actions can use `when` without a query. */
export const pigeonResource = (message: PigeonMessage, scope: Scope) => ({
  type: pigeonThreadKind.id,
  id: message.id,
  label: message.subject,
  icon: message.unread ? "mail" : "mail-open",
  iconLabel: message.unread ? "Unread" : "Read",
  ...(message.unread && { iconColor: "border.accent" }),
  extensionId: scope.extensionId,
  projectId: scope.projectId,
  metadata: { unread: message.unread, starred: message.starred, archived: message.archived, sent: message.sent },
});

export const openPigeonReader = (message: PigeonMessage, scope: Scope) =>
  ({ kind: "panel", panel: pigeonReader, resource: pigeonResource(message, scope) }) satisfies NavigationTarget;

/** Each composer tab gets its own ID; all of them edit the one saved draft. */
export const openPigeonComposer = (id: string, scope: Scope) =>
  ({
    kind: "panel",
    panel: pigeonComposer,
    resource: {
      type: pigeonDraftKind.id,
      id,
      label: "New message",
      icon: "pen-line",
      extensionId: scope.extensionId,
      projectId: scope.projectId,
    },
  }) satisfies NavigationTargetPanel;
