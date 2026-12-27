import type {
  CommandDefinition,
  CommandNotice,
  CommandRef,
  ContractRef,
  JsonObject,
  NavigationTarget,
  ParamObjectSchema,
  ParamsOf,
  WebviewArtifactFile,
  WebviewCommandImplementation,
  WebviewPreferencesGetParams,
  WebviewPreferencesSetParams,
} from "pst-api-contracts/extension-kernel";
import { contractRefId } from "pst-api-contracts/extension-kernel";
import { getCommandValue } from "./command-outcome";
import type { SettingsMap } from "./define-extension";
import type { GuestHost } from "./define-extension-view";
import { createWebviewAccountClient, type WebviewAccountClient } from "./webview-account-client";
import { type ArtifactMountKey, artifactMountId } from "./webview-capabilities";
import type { WebviewCommandQuery, WebviewCommandQueryOptions } from "./webview-command-query";
import { createWebviewControlsClient, type WebviewControlsClient } from "./webview-controls-client";
import { createWebviewEditingClient, type WebviewEditingClient } from "./webview-editing";
import { createWebviewEventsClient, type WebviewEventsClient } from "./webview-events";
import { createWebviewFilesClient, type WebviewFilesClient } from "./webview-files-client";
import { createWebviewPageClient, type WebviewPageClient } from "./webview-page-client";
import { createWebviewPerformanceClient, type WebviewPerformanceClient } from "./webview-performance-client";
import { createWebviewQueryClient } from "./webview-query";
import { getWebviewServiceQueries } from "./webview-service-query";
import { type CommandStreamOptions, openWebviewCommandStream, type WebviewStreamsClient } from "./webview-streams";

// Command types derive from a record of `defineCommand` values (the extension's
// exported commands map), not from `typeof extension`: `defineExtension` cannot keep
// per-command result types (see ADR 0012-temporary-webview-client-type-source).
type CommandCall<TDefinition> =
  TDefinition extends CommandDefinition<infer TSchema, infer TResult, infer _TSettings, infer _TChunk>
    ? TSchema extends ParamObjectSchema
      ? Partial<ParamsOf<TSchema>> extends ParamsOf<TSchema>
        ? (params?: ParamsOf<TSchema>) => Promise<TResult>
        : (params: ParamsOf<TSchema>) => Promise<TResult>
      : () => Promise<TResult>
    : never;

type CommandQueryFn<TDefinition> =
  TDefinition extends CommandDefinition<infer Schema, infer Result, infer _Settings, infer _Chunk>
    ? Schema extends ParamObjectSchema
      ? Partial<ParamsOf<Schema>> extends ParamsOf<Schema>
        ? (params?: ParamsOf<Schema>, options?: WebviewCommandQueryOptions) => WebviewCommandQuery<Result>
        : (params: ParamsOf<Schema>, options?: WebviewCommandQueryOptions) => WebviewCommandQuery<Result>
      : (params?: undefined, options?: WebviewCommandQueryOptions) => WebviewCommandQuery<Result>
    : never;
type CommandFn<TDefinition> = CommandCall<TDefinition> & { query: CommandQueryFn<TDefinition> };

export type WebviewCommandsClient<TCommands> = {
  [K in keyof TCommands & string]: CommandFn<TCommands[K]>;
};

export type WebviewSettingsClient<TSettings> = {
  all: () => Promise<Partial<TSettings>>;
  get: <K extends keyof TSettings & string>(key: K) => Promise<TSettings[K] | undefined>;
  set: <K extends keyof TSettings & string>(key: K, value: TSettings[K]) => Promise<TSettings[K]>;
  /** Remove the stored value and restore the declared fallback. */
  delete: <K extends keyof TSettings & string>(key: K) => Promise<void>;
};

// Without a settings source the client rejects every key, instead of degrading to
// string keys the way the server-side empty settings map does.
type ClientSettingsMap<TSettings> = TSettings extends { properties: unknown }
  ? SettingsMap<TSettings>
  : Record<never, never>;

// Reads go to mounts the webview declared with `artifactsRead(...)`; the host
// enforces mount confinement, media types, and size limits.
export type WebviewArtifactsClient = {
  list: (mount: ArtifactMountKey, prefix?: string) => Promise<WebviewArtifactFile[]>;
  readText: (mount: ArtifactMountKey, path: string) => Promise<string>;
  /** Short-lived URL for an allowlisted raster image, usable in `<img src>`. */
  imageUrl: (mount: ArtifactMountKey, path: string) => Promise<string>;
};

// Kept apart from `commands`, whose keys are the extension's own command names.
type WebviewProvider<P extends object, R> = WebviewCommandImplementation & { command: CommandRef<P, R> };
export type WebviewContractsClient = {
  /** Commands that implement the contract. Needs `commandsDiscover(contract)`. Titles are already translated. */
  discover: <P extends object, R>(contract: ContractRef<P, R>) => Promise<WebviewProvider<P, R>[]>;
  /** Runs a discovered command. Needs `commands.execute`. Failures throw. */
  execute: <P extends object, R>(implementation: WebviewProvider<P, R>, params: NoInfer<P>) => Promise<R>;
};

export type WebviewClient<TCommands, TSettings = undefined> = {
  controls: WebviewControlsClient;
  editing: WebviewEditingClient;
  files: WebviewFilesClient;
  page: WebviewPageClient;
  navigation: { open(target: NavigationTarget): Promise<void> };
  placement: { close(): Promise<void> };
  notify: { toast(notice: CommandNotice): Promise<void> };
  preferences: {
    query(
      name: string,
      scope?: WebviewPreferencesGetParams["scope"],
    ): import("./webview-service-query").WebviewServiceQuery<
      import("pst-api-contracts/extension-kernel").WebviewPreferenceQueryValue
    >;
    get(
      name: string,
      scope?: WebviewPreferencesGetParams["scope"],
    ): Promise<WebviewPreferencesSetParams["value"] | undefined>;
    set(
      name: string,
      value: WebviewPreferencesSetParams["value"],
      scope?: WebviewPreferencesGetParams["scope"],
    ): Promise<{ name: string; value: WebviewPreferencesSetParams["value"] }>;
  };
  artifacts: WebviewArtifactsClient;
  commands: WebviewCommandsClient<TCommands>;
  contracts: WebviewContractsClient;
  streams: WebviewStreamsClient<TCommands>;
  events: WebviewEventsClient;
  queries: ReturnType<typeof createWebviewQueryClient>;
  settings: WebviewSettingsClient<ClientSettingsMap<TSettings>>;
  account: WebviewAccountClient;
  performance: WebviewPerformanceClient;
};

export interface WebviewClientOptions {
  /** Overrides the extension id provided by the host bridge (e.g. in tests). */
  extensionId?: string;
  /** Runs commands in this workspace; omitted commands use the project's default workspace. */
  workspaceId?: string;
}

/**
 * Typed guest-side client over the host bridge. Command params and results come from
 * the extension's exported commands record (`defineCommand` values); settings come
 * from its exported settings contribution. Command outcomes are unwrapped, so
 * failures throw.
 *
 * Import both as types only, so no server code enters the webview bundle:
 *
 * @example
 *   import type { commands } from "../commands";
 *   import type { settings } from "../settings";
 *
 *   const client = createWebviewClient<typeof commands, typeof settings>(host);
 *   const { statuses } = await client.commands["ticket-status.read"]();
 *   const enabled = await client.settings.get("counter.enabled");
 */
export const createWebviewClient = <TCommands extends object, TSettings = undefined>(
  host: GuestHost,
  options?: WebviewClientOptions,
): WebviewClient<TCommands, TSettings> => {
  const extensionId = options?.extensionId ?? host.extensionId;
  if (!extensionId) {
    throw new Error("The host bridge did not provide an extension id. Pass { extensionId } to createWebviewClient.");
  }

  const runCommand = async (commandId: string, params?: JsonObject) => {
    const response = await host.call("commands.execute", {
      commandId,
      params,
      ...(options?.workspaceId ? { workspaceId: options.workspaceId } : {}),
    });
    return getCommandValue(response.outcome);
  };

  // Command keys only exist at the type level, so property access builds the calls.
  const commands = new Proxy(
    {},
    {
      get: (_target, commandKey) => {
        if (typeof commandKey !== "string") return undefined;
        return Object.assign((params?: JsonObject) => runCommand(`${extensionId}.command.${commandKey}`, params), {
          query: (params?: JsonObject, queryOptions?: WebviewCommandQueryOptions) =>
            createWebviewQueryClient(host, extensionId).command(
              { extensionId, kind: "command", id: commandKey },
              params,
              { ...queryOptions, workspaceId: queryOptions?.workspaceId ?? options?.workspaceId },
            ),
        });
      },
    },
  );

  const streams = new Proxy(
    {},
    {
      get: (_target, key) =>
        typeof key !== "string"
          ? undefined
          : (params?: JsonObject, streamOptions?: CommandStreamOptions) =>
              openWebviewCommandStream(
                host,
                { commandId: `${extensionId}.command.${key}`, params, workspaceId: options?.workspaceId },
                streamOptions,
              ),
    },
  );

  const settings = {
    all: async () => (await host.call("extension.settings.all", {})) ?? {},
    get: (key: string) => host.call("extension.settings.get", { key }),
    set: async (key: string, value: unknown) => {
      return (await host.call("extension.settings.set", { key, value })).value;
    },
    delete: async (key: string) => {
      await host.call("extension.settings.delete", { key });
    },
  };

  const artifacts: WebviewArtifactsClient = {
    list: (mount, prefix) =>
      host.call("artifacts.read", {
        op: "list",
        mount: artifactMountId(mount),
        ...(prefix === undefined ? {} : { prefix }),
      }),
    readText: (mount, path) => host.call("artifacts.read", { op: "readText", mount: artifactMountId(mount), path }),
    imageUrl: (mount, path) => host.call("artifacts.read", { op: "imageUrl", mount: artifactMountId(mount), path }),
  };

  const contracts: WebviewContractsClient = {
    discover: (contract) => host.call("commands.discover", { contractId: contractRefId(contract) }),
    execute: <P extends object, R>(implementation: WebviewProvider<P, R>, params: P) =>
      runCommand(implementation.commandId, params as JsonObject) as Promise<R>,
  };

  const events = createWebviewEventsClient(host, extensionId);
  const editing: WebviewEditingClient = createWebviewEditingClient(host);
  const hostClient: Pick<WebviewClient<TCommands, TSettings>, "navigation" | "placement" | "notify" | "preferences"> = {
    navigation: { open: (target) => host.call("navigation.open", { target }) },
    placement: { close: () => host.call("placement.close", {}) },
    notify: { toast: (notice) => host.call("notification.show", notice) },
    preferences: {
      query: (name, scope) =>
        getWebviewServiceQueries(host, "preferences").query({
          service: "preference",
          name,
          scope: scope ?? { scope: "user" },
        }),
      get: (name, scope) => host.call("preferences.get", { name, scope }),
      set: (name, value, scope) => host.call("preferences.set", { name, value, scope }),
    },
  };
  return {
    get queries() {
      return createWebviewQueryClient(host, extensionId);
    },
    ...hostClient,
    controls: createWebviewControlsClient(host, extensionId),
    editing,
    files: createWebviewFilesClient(host),
    page: createWebviewPageClient(host),
    artifacts,
    commands,
    contracts,
    streams,
    events,
    settings,
    account: createWebviewAccountClient(host),
    performance: createWebviewPerformanceClient(host),
  } as WebviewClient<TCommands, TSettings>;
};
