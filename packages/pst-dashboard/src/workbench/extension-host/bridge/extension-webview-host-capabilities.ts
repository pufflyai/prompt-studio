import { CommandOutcomeError, getCommandValue } from "@pstdio/sdk/extensions";
import { validatedCommandOutcomeSchema } from "pstdio-api-contracts";
import type {
  MaybePromise,
  WebviewHostCapability,
  WebviewHostCapabilityParams,
} from "pstdio-api-contracts/extension-kernel";
import type { HostCapability } from "pstdio-extensions/bridge/contract";
import type { HostEventPublisher } from "pstdio-extensions/bridge/host";
import { z } from "zod";
import { createAccountCapability, createAccountReadCapability } from "./account-capability";
import type { ExtensionWebviewHostAdapters } from "./extension-webview-host-adapters";
import { createPerformanceReadCapability } from "./performance-capability";
import { createTerminalSessionCapability } from "./terminal-session-capability";
import { parseWebviewCapabilityParams, WebviewHostCapabilityError } from "./webview-capability-params";
import { createWebviewCommandStreamHandler, withFrameSignal } from "./webview-command-streams";

const commandResponse = z.object({ outcome: validatedCommandOutcomeSchema }).passthrough();
const streamHandlers = new WeakMap<HostEventPublisher, ReturnType<typeof createWebviewCommandStreamHandler>>();
const terminalHandlers = new WeakMap<
  HostEventPublisher,
  {
    terminal: NonNullable<ExtensionWebviewHostAdapters["terminal"]>;
    ownerId?: string;
    capability: ReturnType<typeof createTerminalSessionCapability>;
  }
>();
export const captureWebviewTerminalOwnerStop = (events: HostEventPublisher) =>
  terminalHandlers.get(events)?.capability.captureStop();

export const disposeWebviewTerminalOwner = (hostEvents: HostEventPublisher) => {
  const entry = terminalHandlers.get(hostEvents);
  terminalHandlers.delete(hostEvents);
  return entry?.capability.dispose();
};
const terminalHandler = (
  terminal: ExtensionWebviewHostAdapters["terminal"],
  hostEvents: HostEventPublisher,
  ownerId?: string,
) => {
  let entry = terminalHandlers.get(hostEvents);
  if (!terminal) {
    void entry?.capability.dispose()?.catch((error) => console.error("Terminal owner cleanup failed", error));
    terminalHandlers.delete(hostEvents);
    return;
  }
  if (entry?.terminal !== terminal || entry.ownerId !== ownerId) {
    void entry?.capability.dispose()?.catch((error) => console.error("Terminal owner cleanup failed", error));
    entry = { terminal, ownerId, capability: createTerminalSessionCapability({ terminal, hostEvents }) };
    terminalHandlers.set(hostEvents, entry);
  }
  return entry.capability;
};
const streamHandler = (events: HostEventPublisher) => {
  let handler = streamHandlers.get(events);
  if (!handler) {
    handler = createWebviewCommandStreamHandler(events);
    streamHandlers.set(events, handler);
  }
  return handler;
};
const after = <T>(result: MaybePromise<T>, done: () => unknown) =>
  result instanceof Promise ? result.then(done) : done();

const capability =
  <Name extends WebviewHostCapability>(
    name: Name,
    run: ((params: WebviewHostCapabilityParams[Name]) => unknown) | undefined,
  ) =>
  (input: unknown) => {
    if (!run)
      throw new WebviewHostCapabilityError("unsupported", `The host does not support ${name}.`, { capability: name });
    return run(parseWebviewCapabilityParams(name, input));
  };

const commandExecution = (adapters: ExtensionWebviewHostAdapters) => {
  const { executeCommand, hostEvents } = adapters;
  if (!executeCommand) return undefined;
  return async (request: WebviewHostCapabilityParams["commands.execute"]) => {
    try {
      const response = hostEvents
        ? await withFrameSignal(hostEvents, (signal) => Promise.resolve(executeCommand(request, signal)))
        : await executeCommand(request);
      return commandResponse.parse(response);
    } catch (error) {
      if (error instanceof CommandOutcomeError) return commandResponse.parse({ outcome: error.outcome });
      throw error;
    }
  };
};
const commandStreaming = (adapters: ExtensionWebviewHostAdapters) => {
  const { streamCommand, hostEvents } = adapters;
  if (!streamCommand || !hostEvents) return undefined;
  return (request: WebviewHostCapabilityParams["commands.stream"]) =>
    streamHandler(hostEvents)(request, { stream: streamCommand, publish: adapters.commandCompleted });
};

const editingSession = (adapters: ExtensionWebviewHostAdapters) => {
  const { editing } = adapters;
  const executeCommand = adapters.executeEditingCommand ?? adapters.executeCommand;
  if (!editing || !executeCommand) return;
  return (request: WebviewHostCapabilityParams["editing.session"]) =>
    editing.request(request, async (input, signal) => {
      const response = commandResponse.parse(await executeCommand(input, signal));
      return getCommandValue(response.outcome);
    });
};

const unsavedChangesCapability = (placement: ExtensionWebviewHostAdapters["placement"]) => {
  const report = placement?.setUnsavedChanges?.bind(placement);
  return capability("placement.setUnsavedChanges", report && ((request) => report(request.unsaved)));
};

export const createExtensionWebviewHostCapabilities = (
  adapters: ExtensionWebviewHostAdapters,
  terminalOwnerId?: string,
) => {
  const {
    hostEvents,
    navigation,
    pageParams,
    placement,
    notifications,
    performance,
    settings,
    preferences,
    files,
    artifacts,
    commandContracts,
    terminal,
  } = adapters;

  const terminalCapability = hostEvents ? terminalHandler(terminal, hostEvents, terminalOwnerId) : undefined;
  const readHarnesses = adapters.harnesses?.read.bind(adapters.harnesses);
  const account = createAccountCapability(adapters.account);
  return {
    "harnesses.read": capability("harnesses.read", readHarnesses),
    "resources.changes.observed": capability("resources.changes.observed", undefined),
    "resources.actions": capability("resources.actions", adapters.resourceActions),
    "resources.actions.register": capability("resources.actions.register", adapters.registerResourceAction),
    "commands.execute": capability("commands.execute", commandExecution(adapters)),
    "commands.query": capability("commands.query", adapters.commandQueries?.request.bind(adapters.commandQueries)),
    "commands.stream": capability("commands.stream", commandStreaming(adapters)),
    "commands.discover": capability("commands.discover", commandContracts?.discover),
    "editing.session": capability("editing.session", editingSession(adapters)),
    "editing.text": capability("editing.text", adapters.textEditing?.request.bind(adapters.textEditing)),
    "navigation.open": capability(
      "navigation.open",
      navigation && ((request) => after(navigation.open(request.target), () => undefined)),
    ),
    "page.params.update": capability(
      "page.params.update",
      pageParams &&
        ((request) => {
          const location = pageParams.update(request.params);
          return location instanceof Promise ? location.then((value) => ({ location: value })) : { location };
        }),
    ),
    "placement.close": capability("placement.close", placement && (() => placement.close())),
    "placement.setUnsavedChanges": unsavedChangesCapability(placement),
    "notification.show": capability(
      "notification.show",
      notifications?.show &&
        ((request) =>
          after(
            notifications.show!(
              "type" in request
                ? request
                : {
                    type: request.level,
                    ...(request.title === undefined ? {} : { title: request.title }),
                    message: request.message ?? "",
                  },
            ),
            () => undefined,
          )),
    ),
    "notification.action": capability(
      "notification.action",
      notifications?.create && ((request) => notifications.create!(request)),
    ),
    "notification.resolve": capability(
      "notification.resolve",
      notifications?.resolve && ((request) => notifications.resolve!({ ...request, status: request.status ?? "done" })),
    ),
    "notification.dismiss": capability(
      "notification.dismiss",
      notifications?.resolve && ((request) => notifications.resolve!({ ...request, status: "dismissed" })),
    ),
    "preferences.get": capability(
      "preferences.get",
      preferences &&
        ((request) =>
          "op" in request
            ? (adapters.preferenceQueries?.request(request.query) ??
              Promise.reject(new Error("Retained preference queries are unavailable")))
            : preferences.get(request.name, request.scope)),
    ),
    "preferences.set": capability(
      "preferences.set",
      preferences &&
        ((request) => {
          const scope = request.scope ?? { scope: "user" };
          if (scope.scope === "default")
            throw new WebviewHostCapabilityError(
              "preference_scope_read_only",
              "Default preferences are read-only.",
              {},
            );
          return after(preferences.set(request.name, request.value, scope), () => ({
            name: request.name,
            value: request.value,
          }));
        }),
    ),
    "extension.settings.all": capability("extension.settings.all", settings && (() => settings.all())),
    "extension.settings.get": capability(
      "extension.settings.get",
      settings && ((request) => settings.get(request.key)),
    ),
    "extension.settings.set": capability(
      "extension.settings.set",
      settings &&
        (async (request) => ({ key: request.key, value: (await settings.set(request.key, request.value)).value })),
    ),
    "extension.settings.delete": capability(
      "extension.settings.delete",
      settings && ((request) => settings.delete(request.key)),
    ),
    "terminal.session": capability(
      "terminal.session",
      terminalCapability && ((request) => terminalCapability(request)),
    ),
    "files.upload": capability("files.upload", files && ((request) => files.upload(request))),
    "files.download": capability("files.download", files?.download?.bind(files)),
    "files.save": capability("files.save", files?.save?.bind(files)),
    "files.list": capability("files.list", files && ((request) => files.list(request))),
    "files.delete": capability("files.delete", files && ((request) => files.delete(request))),
    "artifacts.read": capability("artifacts.read", artifacts && ((request) => artifacts.read(request))),
    "performance.read": capability(
      "performance.read",
      createPerformanceReadCapability(performance, hostEvents, adapters.performanceQueries),
    ),
    "performance.control": capability(
      "performance.control",
      performance && ((request) => performance.control(request, hostEvents)),
    ),
    "account.read": capability("account.read", createAccountReadCapability(account, adapters.accountQueries)),
    "account.manage": capability("account.manage", account),
  } satisfies Record<WebviewHostCapability, HostCapability>;
};
