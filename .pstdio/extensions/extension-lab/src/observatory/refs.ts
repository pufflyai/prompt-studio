import type { ExtensionContextBase, NavigationTarget } from "@pstdio/sdk/extensions";
import { type PlannedTarget, statusAttribute } from "./data";

export const observatoryPages = {
  tonight: { kind: "page", id: "observatory" },
  plan: { kind: "page", id: "observatory-plan" },
  log: { kind: "page", id: "observatory-log" },
} as const;
export const targetKind = { kind: "resource-kind", id: "observatory.target" } as const;

type Scope = Pick<ExtensionContextBase, "extensionId" | "projectId">;
/** The status travels as metadata so Actions can use `when` and `disabledWhen` without a query. */
export const targetResource = (target: PlannedTarget, scope: Scope) => ({
  type: targetKind.id,
  id: target.id,
  label: target.name,
  icon: statusAttribute.type.options.find(({ value }) => value === target.status)!.icon,
  extensionId: scope.extensionId,
  projectId: scope.projectId,
  metadata: { status: target.status },
});
/** Points the telescope view at a target. The scene, the list and the camera settings all follow this parameter. */
export const showTarget = (id: string) =>
  ({ kind: "page", page: observatoryPages.tonight, params: { selection: id } }) satisfies NavigationTarget;
