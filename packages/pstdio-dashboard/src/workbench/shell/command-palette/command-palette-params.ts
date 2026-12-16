import { buildCommandParamInitialValues as buildFormValues } from "@pstdio/ui/command-form";
import type { Command, CommandParamSchema, WorkbenchCommandExecutionContext } from "../../model";
import { resourceContextValue } from "../../model/registries/commands/command-resource-params";

export {
  type CommandFilesParamValue,
  type CommandParamEntry,
  type CommandParamValue,
  createCommandFilesParamValue,
  hasCommandParameters,
  isCommandFilesParamValue,
  isFileUploadValue,
  listCommandParamEntries,
  mergeCommandParamArgs,
  normalizeCommandParamValues,
} from "@pstdio/ui/command-form";
export { resolveCommandResourceParams } from "../../model/registries/commands/command-resource-params";

const renameLabelDefault = (
  key: string,
  base: Record<string, unknown>,
  context: WorkbenchCommandExecutionContext | undefined,
  mutation: Command["resourceMutation"],
) => {
  const resource = context?.resource;
  if (mutation?.kind !== "rename" || key !== mutation.labelParam || resource?.type !== mutation.resourceType)
    return undefined;
  const id = base[mutation.idParam];
  return id === undefined || id === resource.id ? resource.label : undefined;
};
export const buildCommandParamInitialValues = (
  params: CommandParamSchema | undefined,
  baseArgs?: unknown,
  context?: WorkbenchCommandExecutionContext,
  mutation?: Command["resourceMutation"],
) => {
  const base =
    typeof baseArgs === "object" && baseArgs !== null && !Array.isArray(baseArgs)
      ? (baseArgs as Record<string, unknown>)
      : {};
  const defaults = Object.fromEntries(
    Object.entries(params ?? {}).map(([key, entry]) => [
      key,
      Object.hasOwn(base, key)
        ? base[key]
        : (renameLabelDefault(key, base, context, mutation) ??
          resourceContextValue({ ...entry, key }, context) ??
          entry.defaultValue),
    ]),
  );
  return buildFormValues(params, defaults);
};

// Conditional inputs retain their draft while hidden. Only active fields participate in submission.
export const visibleCommandParams = (
  schema: CommandParamSchema = {},
  values: Record<string, unknown>,
  resolved: Record<string, unknown> = {},
) =>
  Object.fromEntries(
    Object.entries(schema).filter(([, param]) => {
      // Option commands own the lifetime of their selections and must stay mounted.
      if (param.required || param.resolvedFrom || (param.options && !Array.isArray(param.options))) return true;
      const rule = param.metadata?.visibleWhen;
      if (!rule || typeof rule !== "object" || !("key" in rule) || typeof rule.key !== "string" || !("equals" in rule))
        return true;
      const controller = schema[rule.key];
      const value = controller?.resolvedFrom === "resource" ? resolved[rule.key] : values[rule.key];
      if (controller?.type === "number" && typeof value === "string")
        return value.trim() !== "" && Number.isFinite(Number(value)) && Number(value) === rule.equals;
      return value === rule.equals;
    }),
  );

// Preparation can report uploaded files before another upload fails. Keep drafts outside its schema.
export const mergePreparedValues = (
  current: ReturnType<typeof buildCommandParamInitialValues>,
  visible: CommandParamSchema,
  nextArgs: unknown,
  context?: WorkbenchCommandExecutionContext,
  mutation?: Command["resourceMutation"],
) => ({ ...current, ...buildCommandParamInitialValues(visible, nextArgs, context, mutation) });
