import { resourceActionSchema } from "pst-api-contracts";
import { commandRef, normalizedRef } from "../../workbench/metadata/workbench-extension-metadata-normalizers";
import { createDiagnostic } from "../diagnostics";
import type { Accumulator } from "./accumulator";

const hostKinds = ["session", "workspace"];

export const normalizeResourceActions = (runtime: Accumulator) => {
  const readActions = (extension: Accumulator["extensions"][number]) => {
    const report = (index: number | undefined, expected: string) => {
      const field = index === undefined ? "resourceActions" : `resourceActions.${index}`;
      runtime.diagnostics.push(
        createDiagnostic({
          code: "invalid_resource_action",
          extensionId: extension.id,
          sourcePath: extension.sourcePath,
          message: `Extension "${extension.id}" field "${field}": ${expected}`,
          metadata: { field, expected },
        }),
      );
      return [];
    };
    const { resourceActions } = extension.definition;
    if (resourceActions === undefined) return [];
    if (!Array.isArray(resourceActions)) return report(undefined, "Expected a list of actions");
    return resourceActions.flatMap((declared, index) => {
      const parsed = resourceActionSchema.safeParse(declared);
      if (!parsed.success) return report(index, parsed.error.issues[0].message);
      const command = commandRef(parsed.data.command, extension.id);
      const resource = normalizedRef(parsed.data.resource, extension.id);
      const ownsCommand = runtime.commands.some(
        (candidate) => candidate.extensionId === extension.id && candidate.localId === command.id,
      );
      if (command.extensionId !== extension.id || !ownsCommand)
        return report(index, `Expected a command of this extension, not "${command.id}"`);
      const ownsKind = runtime.resourceKinds.some(
        (kind) => kind.extensionId === extension.id && kind.localId === resource.id,
      );
      const known =
        resource.extensionId === "pstdio"
          ? hostKinds.includes(resource.id)
          : resource.extensionId === extension.id && ownsKind;
      if (!known)
        return report(
          index,
          `Expected a session, a workspace or a resource kind of this extension, not "${resource.id}"`,
        );
      return [
        {
          ...parsed.data,
          id: `${extension.id}.resource-action.${index}`,
          extensionId: extension.id,
          command,
          resource,
        },
      ];
    });
  };
  const actions = runtime.extensions.flatMap(readActions);
  if (actions.length) runtime.resourceActions = actions;
};
