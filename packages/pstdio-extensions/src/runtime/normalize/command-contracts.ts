import { contractRefId, type ParamObjectSchema } from "@pstdio/sdk/extensions";
import { isValidLocalContributionId } from "pstdio-api-contracts/extension-kernel";
import type { ExtensionDiagnostic } from "../../types/runtime";
import { createDiagnostic } from "../diagnostics";
import { isRecord } from "./accumulator";

interface CommandContractsInput {
  extensionId: string;
  commandId: string;
  sourcePath: string;
  params: ParamObjectSchema;
  contracts: unknown;
}

const isContract = (value: unknown): value is { extensionId: string; id: string; schema?: unknown } =>
  isRecord(value) &&
  value.kind === "contract" &&
  typeof value.extensionId === "string" &&
  isValidLocalContributionId(value.extensionId) &&
  typeof value.id === "string" &&
  isValidLocalContributionId(value.id) &&
  (value.schema === undefined || isRecord(value.schema));

/** The first param that breaks the contract: missing, typed differently, or required only by the command. */
const mismatchedParam = (params: ParamObjectSchema, schema: unknown) => {
  if (!isRecord(schema)) return undefined;
  for (const [name, descriptor] of Object.entries(schema)) {
    const input = params[name];
    if (!input || !isRecord(descriptor) || input.type !== descriptor.type) return name;
    if (input.type === "workspace" && input.providers) {
      const allowed = input.providers;
      if (!Array.isArray(descriptor.providers) || descriptor.providers.some((id) => !allowed.includes(id))) return name;
    }
    if (
      (input.type === "select" || input.type === "multi-select") &&
      !input.allowCustomValues &&
      Array.isArray(input.options)
    ) {
      const allowed = new Set(input.options.map((option) => option.value));
      if (
        descriptor.allowCustomValues ||
        !Array.isArray(descriptor.options) ||
        descriptor.options.some(
          (option) => !isRecord(option) || typeof option.value !== "string" || !allowed.has(option.value),
        )
      )
        return name;
    }
  }
  return Object.entries(params).find(
    ([name, descriptor]) =>
      descriptor.required === true && (schema[name] as { required?: unknown } | undefined)?.required !== true,
  )?.[0];
};

/**
 * Returns the runtime ids of the contracts a command implements. A contract whose params schema the
 * command does not satisfy is left out of discovery and reported; the command itself still loads.
 * Contracts are not registered, so an absent owner is not an error.
 */
export const normalizeCommandContracts = (input: CommandContractsInput) => {
  const diagnostics: ExtensionDiagnostic[] = [];
  const ids: string[] = [];
  const seen = new Set<string>();
  if (!Array.isArray(input.contracts)) return { ids, diagnostics };

  const report = (code: string, message: string, metadata: Record<string, string>) =>
    diagnostics.push(
      createDiagnostic({
        code,
        message,
        extensionId: input.extensionId,
        commandId: input.commandId,
        sourcePath: input.sourcePath,
        metadata,
      }),
    );

  for (const contract of input.contracts) {
    if (!isContract(contract)) {
      report("invalid_command_contract", `Command "${input.commandId}" lists an invalid contract in implements`, {});
      continue;
    }
    const contractId = contractRefId(contract);
    if (seen.has(contractId)) continue;
    seen.add(contractId);
    const param = mismatchedParam(input.params, contract.schema);
    if (param !== undefined) {
      report(
        "command_contract_params_mismatch",
        `Command "${input.commandId}" does not match contract "${contractId}" for param "${param}"`,
        { contractId, param },
      );
      continue;
    }
    ids.push(contractId);
  }
  return { ids, diagnostics };
};
