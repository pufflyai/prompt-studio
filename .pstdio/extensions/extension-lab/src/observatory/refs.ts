import type { ExtensionContextBase, NavigationTarget } from "@pstdio/sdk/extensions";
import type { PlannedTarget } from "./data";

export const observatoryPages = {
  plan: { kind: "page", id: "observatory" },
  log: { kind: "page", id: "observatory-log" },
  sky: { kind: "page", id: "observatory-sky" },
  target: { kind: "page", id: "observatory-target" },
} as const;
export const targetKind = { kind: "resource-kind", id: "observatory.target" } as const;

type Scope = Pick<ExtensionContextBase, "extensionId" | "projectId">;
/** The status travels as metadata so Actions can use `when` and `disabledWhen` without a query. */
export const targetResource = (target: PlannedTarget, scope: Scope) => ({
  type: targetKind.id,
  id: target.id,
  label: target.name,
  extensionId: scope.extensionId,
  projectId: scope.projectId,
  metadata: { status: target.status },
});
export const openTarget = (target: PlannedTarget, scope: Scope) =>
  ({
    kind: "page",
    page: observatoryPages.target,
    resource: targetResource(target, scope),
  }) satisfies NavigationTarget;
