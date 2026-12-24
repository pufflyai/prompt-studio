import { type CommandDefinition, contributionRefId, type MenuContribution } from "@pstdio/sdk/extensions";
import { canonicalCliPath, historicalCliPaths } from "pst-api-contracts/extension-host";
import { normalizeCliPath } from "../../artifacts/path-normalization";
import type { NormalizedExtension, RuntimeCliContribution, RuntimeCommandRecord } from "../../types/runtime";
import { createDiagnostic } from "../diagnostics";
import type { LoadedExtensionSource } from "../loader";
import { type Accumulator, isRecord, type RegistryIndex } from "./accumulator";
import { normalizeCommandContracts } from "./command-contracts";
import { contributionArray, uniqueContributions } from "./contribution-collection";
import { asLocalizableString, isLocalizableString } from "./localizable";
import { hasCompatibleSlotKind } from "./slot-kind";

// Read declared legacy properties (including getters) and exclude private extension metadata.
const legacyAction = (menu: MenuContribution): MenuContribution => ({
  slot: menu.slot,
  label: menu.label,
  group: menu.group,
  placement: menu.placement,
  icon: menu.icon,
  when: menu.when,
  disabledWhen: menu.disabledWhen,
  disabledReason: menu.disabledReason,
  params: menu.params,
  presentation: menu.presentation,
});

const splitCommandKey = (key: string) => key.split(".");

const normalizeCommandPalette = (palette: unknown): RuntimeCommandRecord["palette"] => {
  if (Array.isArray(palette)) return palette.filter(isRecord) as RuntimeCommandRecord["palette"];
  return [];
};

const normalizeCommandParams = (ext: NormalizedExtension, value: unknown): RuntimeCommandRecord["params"] => {
  if (!isRecord(value)) return {};

  return Object.fromEntries(
    Object.entries(value).map(([key, descriptor]) => {
      if (!isRecord(descriptor) || descriptor.type !== "template" || typeof descriptor.templateType !== "string") {
        return [key, descriptor];
      }
      const templateType = descriptor.templateType.includes(".template-type.")
        ? descriptor.templateType
        : contributionRefId({ extensionId: ext.id, kind: "template-type", id: descriptor.templateType });
      return [key, { ...descriptor, templateType }];
    }),
  ) as RuntimeCommandRecord["params"];
};

const exampleUsesCommandPath = (example: string, routes: string[][]) => {
  const tokens = example.trim().split(/\s+/);
  if (tokens[0] !== "pstdio" && tokens[0] !== "pst") return false;
  const commandTokens = tokens.slice(1);
  return routes.some(
    (route) =>
      route.length <= commandTokens.length && route.every((segment, index) => commandTokens[index] === segment),
  );
};

const validateCliExamples = (
  ext: NormalizedExtension,
  source: LoadedExtensionSource,
  commandId: string,
  contribution: RuntimeCliContribution,
  runtime: Accumulator,
) => {
  const routes = [
    [ext.id, ...contribution.path],
    [ext.name, ...contribution.path],
    ...(contribution.deprecatedPaths ?? []),
  ];
  for (const example of contribution.examples ?? []) {
    if (exampleUsesCommandPath(example, routes)) continue;
    runtime.diagnostics.push(
      createDiagnostic({
        code: "invalid_cli_example",
        message: `CLI example for "${commandId}" does not use its command path or an alias`,
        extensionId: ext.id,
        commandId,
        sourcePath: source.sourcePath,
        metadata: { example },
      }),
    );
  }
};

const canonicalExamples = (examples: string[] | undefined, canonical: string, aliases: string[][]) =>
  examples?.map((example) => {
    const match = /^(pst|pstdio)\s+(.+)$/.exec(example);
    if (!match) return example;
    const previous = aliases
      .map((parts) => parts.join(" "))
      .find((path) => match[2] === path || match[2]!.startsWith(`${path} `));
    return previous ? `${match[1]} ${canonical}${match[2]!.slice(previous.length)}` : example;
  });

const normalizeCommandCli = (
  ext: NormalizedExtension,
  source: LoadedExtensionSource,
  commandId: string,
  localId: string,
  cli: unknown,
  runtime: Accumulator,
  cliKeys: Map<string, RuntimeCliContribution>,
): RuntimeCliContribution | undefined => {
  if (cli !== true && !isRecord(cli)) return undefined;
  const options = cli === true ? {} : cli;

  const customPath = Array.isArray(options.path) ? (options.path as string[]) : splitCommandKey(localId);
  const normalized = normalizeCliPath(canonicalCliPath(ext.id, localId, customPath));
  if (!normalized) return undefined;

  const pathKey = [ext.id, ...normalized.segments].join(" ");

  const contribution: RuntimeCliContribution = {
    extensionId: ext.id,
    commandId,
    name: ext.id,
    path: normalized.segments,
    pathKey,
    description: asLocalizableString(options.description),
    examples: Array.isArray(options.examples)
      ? options.examples.filter((example): example is string => typeof example === "string")
      : undefined,
    hidden: typeof options.hidden === "boolean" ? options.hidden : undefined,
    deprecatedPaths: historicalCliPaths(ext.id, localId, normalized.segments),
  };
  contribution.examples = canonicalExamples(contribution.examples, pathKey, [
    ...(contribution.deprecatedPaths ?? []),
    // Older SDKs authored examples with root shortcuts. Rewrite that help text
    // without registering those declarations as routes or rejecting the source.
    ...(Array.isArray(options.globalAliases) ? options.globalAliases.filter(Array.isArray) : []),
  ]);
  validateCliExamples(ext, source, commandId, contribution, runtime);

  const existing = cliKeys.get(pathKey);
  if (existing) {
    runtime.diagnostics.push(
      createDiagnostic({
        code: "duplicate_cli_path",
        message: `CLI path "${pathKey}" is already provided by ${existing.commandId}`,
        extensionId: ext.id,
        commandId,
        metadata: {
          existingCommandId: existing.commandId,
          existingExtensionId: existing.extensionId,
          pathKey,
        },
        sourcePath: source.sourcePath,
      }),
    );
    return contribution;
  }

  cliKeys.set(pathKey, contribution);
  runtime.cli.push(contribution);
  return contribution;
};

export const registerCommandRecord = (record: RuntimeCommandRecord, runtime: Accumulator, index: RegistryIndex) => {
  const existing = index.commandIds.get(record.id) ?? index.privateHandlerIds.get(record.id);
  if (existing) {
    runtime.diagnostics.push(
      createDiagnostic({
        code: "duplicate_command_id",
        message: `Command id "${record.id}" is already provided by ${existing.sourcePath}`,
        extensionId: record.extensionId,
        commandId: record.id,
        sourcePath: record.sourcePath,
      }),
    );
    return false;
  }

  index.commandIds.set(record.id, record);
  runtime.commands.push(record);
  return true;
};

export const registerCommands = (
  ext: NormalizedExtension,
  source: LoadedExtensionSource,
  runtime: Accumulator,
  index: RegistryIndex,
) => {
  const definitions = uniqueContributions({
    ext,
    source,
    runtime,
    kind: "command",
    contributions: contributionArray<CommandDefinition>(source.definition.commands),
  });

  for (const command of definitions) {
    const localId = command.id;
    const commandId = `${ext.id}.command.${localId}`;

    if (!isRecord(command) || !isLocalizableString(command.title) || typeof command.run !== "function") {
      runtime.diagnostics.push(
        createDiagnostic({
          code: "invalid_command",
          message: `Command "${commandId}" must define title and run(ctx, params)`,
          extensionId: ext.id,
          commandId,
          sourcePath: source.sourcePath,
        }),
      );
      continue;
    }

    const cli = normalizeCommandCli(ext, source, commandId, localId, command.cli, runtime, index.cliKeys);

    const bindings = (source.definition.surface ?? []).flatMap((element, surfaceIndex) => {
      if (element.kind !== "action" || element.command.id !== localId) return [];
      const { kind: _kind, command: _command, ...action } = element;
      return [{ ...action, surfaceIndex }];
    });
    const legacy = (Array.isArray(command.menus) ? command.menus : []).filter((menu, index) => {
      if (!isRecord(menu)) return false;
      return hasCompatibleSlotKind({
        runtime,
        source: { extensionId: ext.id, sourcePath: source.sourcePath },
        expected: "menu",
        slot: menu.slot,
        contributionId: `${commandId}.menu.${index}`,
      });
    });

    const params = normalizeCommandParams(ext, command.params);
    const contracts = normalizeCommandContracts({
      extensionId: ext.id,
      commandId,
      sourcePath: source.sourcePath,
      params,
      contracts: command.implements,
    });
    runtime.diagnostics.push(...contracts.diagnostics);

    const record: RuntimeCommandRecord = {
      id: commandId,
      localId,
      extensionId: ext.id,
      name: ext.name,
      sourcePath: source.sourcePath,
      title: command.title,
      description: asLocalizableString(command.description),
      params,

      palette: normalizeCommandPalette(command.palette),
      cli,
      automation: command.automation === true,
      copyResultToClipboard: command.copyResultToClipboard,
      mutating: command.mutating === true,
      readOnly: command.readOnly === true ? true : undefined,
      stream: command.stream,
      resourceMutation: command.resourceMutation,
      confirmation: command.confirmation,
      requiresOwnerConfirmation: command.requiresOwnerConfirmation === true ? true : undefined,
      implements: contracts.ids.length ? contracts.ids : undefined,
      run: command.run as RuntimeCommandRecord["run"],
    };

    if (registerCommandRecord(record, runtime, index) && (legacy.length || bindings.length)) {
      // Only a validated JSX surface can set layout or influence authored ordering.
      runtime.actionBindings[commandId] = [...legacy.map(legacyAction), ...bindings];
    }
  }
};
