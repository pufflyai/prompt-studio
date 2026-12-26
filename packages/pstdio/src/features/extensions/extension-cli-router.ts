import type {
  CommandExecuteRequest,
  CommandExecutionResult,
  ExtensionCommandRecord,
  ListExtensionCommandsResponse,
  LocalizableString,
} from "@pstdio/sdk/api";
import type { ExtensionClient } from "@pstdio/sdk/client";
import { apiClient } from "../api-client";
import { resolveProjectId as defaultResolveProjectId } from "../projects/resolve-project-id";
import { isHistoricalCliAlias, warnDeprecatedExtensionCommand } from "./deprecated-extension-command";
import { describeParamValue, formatParamName, parseExtensionCommandArgs } from "./extension-cli-args";
import { printExtensionCommandStream } from "./extension-cli-stream";
import {
  buildExtensionCommandTable,
  type ExtensionCommandCollision,
  type ExtensionCommandTable,
} from "./extension-command-table";

export { parseExtensionCommandArgs } from "./extension-cli-args";
export type { ExtensionCommandCollision, ExtensionCommandTable } from "./extension-command-table";
export { buildExtensionCommandTable } from "./extension-command-table";

type TranslationRecord = NonNullable<ListExtensionCommandsResponse["translations"]>[number];

type DispatchDeps = {
  streamCommand: ExtensionClient["streamCommand"];
  cwd: () => string;
  execute: (commandId: string, request: CommandExecuteRequest) => Promise<CommandExecutionResult>;
  listCommands: (projectId: string) => Promise<ListExtensionCommandsResponse>;
  log: (message: string) => void;
  error?: (message: string) => void;
  resolveProjectId: (
    cwd: string,
    explicitId?: string,
  ) => { projectId: string; root: string | null; workspaceId?: string };
};

const pathParts = (path: string) => path.split(/\s+/).filter(Boolean);

const displayString = (value: LocalizableString | undefined) => {
  if (value === undefined) return "";
  if (typeof value === "string") return value;
  return value.default ?? value.$l10n;
};

const localeCandidates = (locale: string) => {
  const normalized = locale.replace(/\..*$/, "").replace("_", "-");
  const base = normalized.split("-")[0];
  return Array.from(new Set([normalized, base].filter((candidate): candidate is string => Boolean(candidate))));
};

const processLocale = () => process.env.LC_ALL ?? process.env.LC_MESSAGES ?? process.env.LANG ?? "en";

const resolveTranslatedString = (
  value: LocalizableString | undefined,
  extensionId: string,
  translations: TranslationRecord[],
  locale: string,
) => {
  if (value === undefined || typeof value === "string") return value;
  const record = translations.find((candidate) => candidate.extensionId === extensionId);
  if (!record) return displayString(value);

  for (const candidate of localeCandidates(locale)) {
    const translated = record.bundles[candidate]?.[value.$l10n];
    if (translated !== undefined) return translated;
  }

  return record.bundles[record.defaultLocale]?.[value.$l10n] ?? displayString(value);
};

const localizeCommands = (
  commands: ExtensionCommandRecord[],
  translations: TranslationRecord[],
  locale: string,
): ExtensionCommandRecord[] =>
  commands.map((command) => ({
    ...command,
    title: resolveTranslatedString(command.title, command.extensionId, translations, locale) ?? command.id,
    description: resolveTranslatedString(command.description, command.extensionId, translations, locale),
    params:
      command.params &&
      Object.fromEntries(
        Object.entries(command.params).map(([name, descriptor]) => [
          name,
          {
            ...descriptor,
            description: resolveTranslatedString(descriptor.description, command.extensionId, translations, locale),
          },
        ]),
      ),
  }));

const firstOptionIndex = (args: string[]) => {
  const index = args.findIndex((arg) => arg.startsWith("-"));
  return index === -1 ? args.length : index;
};

const extractGlobalOptions = (rawArgs: string[]) => {
  const args: string[] = [];
  let projectId: string | undefined;
  let json = false;

  for (let index = 0; index < rawArgs.length; index += 1) {
    const arg = rawArgs[index];
    if (arg === "--project-id") {
      projectId = rawArgs[index + 1];
      index += 1;
      continue;
    }
    if (arg?.startsWith("--project-id=")) {
      projectId = arg.slice("--project-id=".length);
      continue;
    }
    if (arg === "--json") {
      json = true;
      continue;
    }
    if (arg !== undefined) args.push(arg);
  }

  return { args, json, projectId };
};

const formatCollision = (collision: ExtensionCommandCollision) => {
  const providers = collision.commands
    .map((command) => `pst ${command.cliPath ?? command.id}`)
    .sort((a, b) => a.localeCompare(b))
    .join(", ");
  return `CLI path "${collision.path}" is provided by multiple extension commands: ${providers}`;
};

// The CLI emits a command's result as JSON so callers can pipe/parse it; it owns
// no bespoke per-command formatting.
const outputForResponse = (response: CommandExecutionResult, json: boolean) => {
  if (json) return JSON.stringify(response);
  if (response.outcome.status === "success") return JSON.stringify(response.outcome.value ?? null);
  return `${response.outcome.status}: ${response.outcome.reason ?? response.outcome.code ?? response.commandId}`;
};

const defaultDeps = (): DispatchDeps => ({
  cwd: () => process.cwd(),
  execute: (commandId, request) => apiClient().extensions.execute(commandId, request),
  streamCommand: (...args) => apiClient().extensions.streamCommand(...args),
  listCommands: (projectId) => apiClient().extensions.listCommands(projectId),
  log: (message) => console.log(message),
  error: (message) => console.error(message),
  resolveProjectId: defaultResolveProjectId,
});

// Mirrors the yargs command-group layout (scriptName-prefixed paths, aligned
// descriptions, an Options section) so an extension namespace reads the same as a
// core group like `pst projects --help`.
export const renderNamespaceHelp = (namespace: string, table: ExtensionCommandTable) => {
  const routes = (table.byNamespace.get(namespace) ?? [])
    .flatMap((command) => (command.cliPath ? [{ command, path: command.cliPath }] : []))
    .sort((a, b) => a.path.localeCompare(b.path));

  if (routes.length === 0) return `No extension commands are enabled for namespace "${namespace}".`;

  const rows = routes.map((route) => ({
    command: `pst ${route.path}`,
    description: displayString(route.command.description ?? route.command.title),
  }));
  const width = Math.max(...rows.map((row) => row.command.length));

  const lines = [`pst ${namespace} [command]`, "", "Commands:"];
  for (const row of rows) lines.push(`  ${row.command.padEnd(width)}  ${row.description}`.trimEnd());
  lines.push("", "Options:", "  --help  Show help  [boolean]");
  return lines.join("\n");
};

export const renderCommandHelp = (command: ExtensionCommandRecord) => {
  const lines = [
    command.cliPath ? `pst ${command.cliPath}` : command.id,
    "",
    displayString(command.description ?? command.title),
    "",
    `Command: ${command.id}`,
  ];
  lines.push(`Provider: ${command.extensionId}`);

  const deprecatedPaths = command.cliAliases?.filter((path) => isHistoricalCliAlias(command, path));
  if (deprecatedPaths?.length) {
    lines.push("", "Aliases:", ...deprecatedPaths.map((path) => `  ${path} (deprecated)`));
  }

  lines.push("", "  --stream  Stream command chunks as NDJSON");
  const params = Object.entries(command.params ?? {});
  if (params.length > 0) {
    lines.push("", "Options:");
    for (const [name, descriptor] of params) {
      lines.push(
        `  ${formatParamName(name)}${describeParamValue(descriptor)}  ${displayString(descriptor.description)}`.trimEnd(),
      );
    }
  }

  if (command.examples?.length) {
    // Previously installed extensions can still supply examples using the old launcher.
    lines.push("", "Examples:", ...command.examples.map((example) => `  ${example.replace(/^pstdio(?=\s)/, "pst")}`));
  }

  return lines.join("\n");
};

// The router, unlike the dashboard, has no schema layer in front of it, so it must
// reject invocations missing a required param itself — otherwise a command reads
// `undefined` for a value it declared required and can persist malformed data.
const missingRequiredParams = (command: ExtensionCommandRecord, params: Record<string, unknown>) =>
  Object.entries(command.params ?? {})
    .filter(([name, descriptor]) => descriptor?.required === true && params[name] === undefined)
    .map(([name]) => name);

const paramsWithSessionContext = (command: ExtensionCommandRecord, params: Record<string, unknown>) => {
  if (!command.params?.sessionId || params.sessionId !== undefined) return params;
  const sessionId = process.env.PSTDIO_SESSION_ID?.trim();
  return sessionId ? { ...params, sessionId } : params;
};

const hasExtensionCommandRoute = (parts: string[], table: ExtensionCommandTable) => {
  const namespace = parts[0];
  return Boolean(namespace && table.byNamespace.has(namespace));
};

const showNamespaceHelp = (parts: string[], table: ExtensionCommandTable, deps: DispatchDeps, json: boolean) => {
  const path = parts.join(" ");
  const help = renderNamespaceHelp(parts[0]!, table);
  const group = !parts[1] || [...table.byPath.keys()].some((candidate) => candidate.startsWith(`${path} `));
  if (!group) {
    (deps.error ?? deps.log)(`Unknown command "pst ${path}".\n\n${help}`);
    return 1;
  }
  const commands = table.byNamespace.get(parts[0]!) ?? [];
  const owners = new Set(commands.map((command) => command.extensionId));
  const canonicalGroup = commands.some((command) => command.cliPath?.startsWith(`${path} `));
  if (!canonicalGroup && owners.size === 1 && !json)
    (deps.error ?? deps.log)(`Deprecated: pst ${path} --help is replaced by pst ${[...owners][0]} --help.`);
  deps.log(help);
  return 0;
};

export const dispatchExtensionCliCommand = async (input: {
  rawArgs: string[];
  requestProof?: () => Promise<string | undefined> | undefined;
  deps?: Partial<DispatchDeps>;
  onCommandResolved?: (command: ExtensionCommandRecord) => void;
}) => {
  const deps = { ...defaultDeps(), ...input.deps };
  const global = extractGlobalOptions(input.rawArgs);
  const { projectId, workspaceId } = deps.resolveProjectId(deps.cwd(), global.projectId);
  const metadata = await deps.listCommands(projectId);
  const commands = localizeCommands(metadata.commands, metadata.translations ?? [], processLocale());
  const table = buildExtensionCommandTable(commands, metadata.extensionIds);
  const commandPathParts = global.args.slice(0, firstOptionIndex(global.args));
  const commandPath = commandPathParts.join(" ");

  if (!hasExtensionCommandRoute(commandPathParts, table)) return null;

  const collision = table.collisions.find((candidate) => candidate.path === commandPath);
  if (collision) {
    deps.error?.(formatCollision(collision));
    return 1;
  }

  const command = table.byPath.get(commandPath);
  if (!command) return showNamespaceHelp(commandPathParts, table, deps, global.json);

  input.onCommandResolved?.(command);
  warnDeprecatedExtensionCommand(command, commandPath, deps.error ?? deps.log, !global.json);

  const commandArgs = global.args.slice(pathParts(commandPath).length);
  const parsed = parseExtensionCommandArgs(command, commandArgs);
  const params = paramsWithSessionContext(command, parsed.params);
  if (parsed.help) {
    deps.log(renderCommandHelp(command));
    return 0;
  }

  const missing = missingRequiredParams(command, params);
  if (missing.length > 0) {
    deps.error?.(
      `Missing required ${missing.length === 1 ? "option" : "options"}: ${missing.map(formatParamName).join(", ")}`,
    );
    return 1;
  }

  // Discovery can take longer than the single-use proof remains valid.
  const proof = await input.requestProof?.();
  const client = proof ? apiClient(proof).extensions : undefined;
  if (parsed.stream)
    return printExtensionCommandStream({
      commandId: command.id,
      request: { projectId, workspaceId, params, source: "cli" },
      streamCommand: client?.streamCommand ?? deps.streamCommand,
      log: deps.log,
    });

  const response = await (client?.execute ?? deps.execute)(command.id, {
    projectId,
    workspaceId,
    params,
    source: "cli",
  });
  const json = global.json || parsed.json;
  const write = response.outcome.ok ? deps.log : (deps.error ?? deps.log);
  write(outputForResponse(response, json));
  return response.outcome.ok ? 0 : 1;
};
