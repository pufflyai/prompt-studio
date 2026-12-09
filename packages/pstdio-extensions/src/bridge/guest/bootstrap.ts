import { installWebviewKeyboardRelay } from "@pstdio/sdk/extensions/keyboard";
import type { WebviewHostProps, WebviewKeyboardShortcut } from "pstdio-api-contracts/extension-kernel";
import { guest } from "rimless";
import type { HostApi, HostEventMessage, InitMessage, PropsUpdateMessage, ThemeUpdateMessage } from "../contract";
import { sizesToContentHeight } from "../contract";
import { createWebviewHostProps } from "../contract/host-props";
import { normalizeRuntimeError } from "../normalize-error";
import { createThemeApplier } from "./apply-theme";
import { createGuestHost, createPropsStore, type ExtensionViewModule } from "./define-extension-view";
import { installEscapeForwarder } from "./escape-forwarder";
import { availableKeyboardShortcuts } from "./keyboard-owner";
import { installKeyboardShortcuts } from "./keyboard-shortcuts";
import { installModifierForwarder } from "./modifier-forwarder";
import { observeContentHeight } from "./observe-content-height";
import { observeContentWidth } from "./observe-content-width";
import { observePaintSnapshots } from "./paint-snapshot";
import { createViewLifecycle } from "./view-lifecycle";
import { createViewVisibility } from "./view-visibility";

const MOUNT_ID = "pstdio-extension-mount";

const createMemoryStorage = (): Storage => {
  const values = new Map<string, string>();

  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key: string) => values.get(key) ?? null,
    key: (index: number) => Array.from(values.keys())[index] ?? null,
    removeItem: (key: string) => values.delete(key),
    setItem: (key: string, value: string) => values.set(key, value),
  };
};

const installOpaqueOriginStorageFallbacks = () => {
  for (const storageName of ["localStorage", "sessionStorage"] as const) {
    try {
      void window[storageName];
    } catch {
      Object.defineProperty(window, storageName, {
        configurable: true,
        value: createMemoryStorage(),
      });
    }
  }
};

let themeApplier: ReturnType<typeof createThemeApplier> | undefined;
const applyTheme = (...args: Parameters<ReturnType<typeof createThemeApplier>>) => {
  themeApplier ??= createThemeApplier(document);
  themeApplier(...args);
};

const injectStyles = (urls: string[]) => {
  for (const url of urls) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = url;
    document.head.appendChild(link);
  }
};

const ensureMount = () => {
  let element = document.getElementById(MOUNT_ID);
  if (!element) {
    element = document.createElement("div");
    element.id = MOUNT_ID;
    element.style.height = "100%";
    element.style.width = "100%";
    document.body.appendChild(element);
  }
  return element;
};

// The rimless guest accepts a handshake and calls from any window, so a sibling or nested frame
// could mount its own module with this webview's host capabilities. Only the host page that embeds
// this frame may use the bridge. The window identity is the check: this opaque-origin frame has no
// trusted copy of the host origin, and only the host page can post with `source === window.parent`.
const acceptBridgeMessagesOnlyFromHost = () => {
  window.addEventListener(
    "message",
    (event) => {
      const action = (event.data as { action?: unknown } | null)?.action;
      if (typeof action !== "string" || !action.startsWith("RIMLESS/")) return;
      if (event.source !== window.parent) event.stopImmediatePropagation();
    },
    { capture: true },
  );
};

const start = async () => {
  installOpaqueOriginStorageFallbacks();
  acceptBridgeMessagesOnlyFromHost();

  const visibility = createViewVisibility(document);
  const propsStore = createPropsStore<WebviewHostProps>(createWebviewHostProps());
  const hostEventListeners = new Map<string, Set<(payload: unknown) => void>>();
  const subscribeHostEvent = (scope: string, handler: (payload: unknown) => void) => {
    const handlers = hostEventListeners.get(scope) ?? new Set();
    handlers.add(handler);
    hostEventListeners.set(scope, handlers);
    return () => {
      handlers.delete(handler);
    };
  };
  let viewVisible = true;
  let paintGeneration = "";
  const queryGenerations = new Map<string, string>();
  let paint: ReturnType<typeof observePaintSnapshots> | undefined;
  const acceptPaint = (value: unknown) => {
    const snapshot = value as
      | { data?: unknown; stale?: boolean; fetching?: boolean; retired?: boolean; error?: unknown }
      | undefined;
    paint?.value(
      snapshot?.data !== undefined && !snapshot.retired,
      Boolean(
        snapshot?.data !== undefined && !snapshot.stale && !snapshot.fetching && !snapshot.retired && !snapshot.error,
      ),
    );
  };
  let stopSizing: (() => void) | undefined;
  const updateSizing = (sizing: InitMessage["sizing"]) => {
    stopSizing?.();
    stopSizing = undefined;
    const mount = ensureMount();
    mount.style.height = "100%";
    mount.style.width = "100%";
    if (sizing === "content-width")
      stopSizing = observeContentWidth(mount, (width) => connection.remote.contentWidthChanged(width));
    if (sizesToContentHeight(sizing))
      stopSizing = observeContentHeight(mount, (height) => connection.remote.contentHeightChanged?.(height), sizing);
  };
  const viewLifecycle = createViewLifecycle(async (message: InitMessage) => {
    injectStyles(message.styles);
    const module = (await import(/* @vite-ignore */ message.moduleUrl)) as {
      default?: ExtensionViewModule;
    } & Partial<ExtensionViewModule>;
    const view = module.default ?? (module.mount ? (module as ExtensionViewModule) : undefined);
    if (!view?.mount) throw new Error("Extension module does not export a default view (defineExtensionView).");

    const host = createGuestHost(
      async (request) => {
        const generation = paintGeneration;
        const params = request.params as { requestId?: string; operation?: string } | undefined;
        if (request.method === "commands.query" && params?.requestId) {
          if (params.operation === "close") queryGenerations.delete(params.requestId);
          else queryGenerations.set(params.requestId, generation);
        }
        const reply = await connection.remote.call(request);
        if (request.method === "commands.query" && reply.ok && generation === paintGeneration) acceptPaint(reply.value);
        return reply;
      },
      subscribeHostEvent,
      message.extensionId,
      propsStore,
    );
    const mount = ensureMount();
    updateSizing(message.sizing);
    paintGeneration = message.paintGeneration ?? "";
    paint?.dispose();
    paint = observePaintSnapshots(
      mount,
      (snapshot) => {
        void connection.remote.paintSnapshot?.(snapshot);
      },
      () => viewVisible && !document.hidden,
      paintGeneration,
    );
    paint.value(
      Boolean(message.props.commandQueries?.values.some((seed) => seed.snapshot.data !== undefined)) ||
        !message.props.commandQueries,
      !message.props.commandQueries,
    );
    const dispose = await view.mount(mount, host, propsStore);
    return () => {
      paint?.dispose();
      stopSizing?.();
      dispose?.();
    };
  });
  let inputForwardersInstalled = false;
  let keyboardShortcuts: readonly WebviewKeyboardShortcut[] = [];
  const keyboardRelay = installWebviewKeyboardRelay({
    shortcuts: () => keyboardShortcuts,
    dispatch: (request) => {
      if (keyboardShortcuts.find((shortcut) => shortcut.id === request.id)?.entry === "mode")
        (document.activeElement as HTMLElement | null)?.blur();
      void connection.remote.dispatchShortcut(request).catch(() => {});
    },
  });

  const connection = await guest.connect({
    sizingUpdate: ({ sizing }: Pick<InitMessage, "sizing">) => updateSizing(sizing),
    visibilityUpdate: (visible: boolean) => {
      viewVisible = visible;
      visibility.setVisible(visible);
    },
    keyboardUpdate: (shortcuts: readonly WebviewKeyboardShortcut[]) => {
      keyboardShortcuts = shortcuts;
      keyboardRelay.update();
    },
    restoreFocus: () => {
      keyboardRelay.restoreFocus();
      if (document.activeElement === document.body)
        document
          .querySelector<HTMLElement>('[autofocus], [contenteditable="true"], textarea, input, button, [tabindex="0"]')
          ?.focus();
    },
    init: async (message: InitMessage) => {
      try {
        viewVisible = message.visible ?? true;
        visibility.setVisible(viewVisible);
        keyboardShortcuts = message.keyboardShortcuts ?? [];
        applyTheme(message.theme, message.themeVariables, message.themeStyles);
        propsStore.set(message.props);
        await viewLifecycle.initialize(message);

        if (!inputForwardersInstalled) {
          inputForwardersInstalled = true;
          installKeyboardShortcuts(
            document,
            () => availableKeyboardShortcuts(document, keyboardShortcuts),
            (request) => {
              void connection.remote.dispatchShortcut(request).catch(() => {});
            },
          );
          installEscapeForwarder(document, (event) => connection.remote.dispatchKeyboardEvent(event));
          installModifierForwarder(document, (event) => connection.remote.dispatchKeyboardEvent(event));
          for (const type of ["pointerdown", "click"] as const) {
            document.addEventListener(
              type,
              (event) => {
                connection.remote.dispatchPointerEvent({
                  type,
                  clientX: event.clientX,
                  clientY: event.clientY,
                  button: event.button,
                  buttons: event.buttons,
                  pointerId: event.pointerId,
                  pointerType: event.pointerType,
                  isPrimary: event.isPrimary,
                  ctrlKey: event.ctrlKey,
                  metaKey: event.metaKey,
                  altKey: event.altKey,
                  shiftKey: event.shiftKey,
                });
              },
              true,
            );
          }
        }
      } catch (error) {
        const payload = normalizeRuntimeError(error);
        connection.remote.runtimeError(payload);
        throw error instanceof Error ? error : new Error(payload.message);
      }
    },
    themeUpdate: (message: ThemeUpdateMessage) => {
      applyTheme(message.theme, message.variables, message.styles);
    },
    propsUpdate: (message: PropsUpdateMessage) => {
      if (message.paintGeneration && message.paintGeneration !== paintGeneration) {
        paintGeneration = message.paintGeneration;
        queryGenerations.clear();
        paint?.dispose();
        paint = observePaintSnapshots(
          ensureMount(),
          (snapshot) => {
            void connection.remote.paintSnapshot?.(snapshot);
          },
          () => viewVisible && !document.hidden,
          paintGeneration,
        );
        paint.value(
          Boolean(message.props.commandQueries?.values.some((seed) => seed.snapshot.data !== undefined)) ||
            !message.props.commandQueries,
          !message.props.commandQueries,
        );
      }
      propsStore.set(message.props);
    },
    hostEvent: (message: HostEventMessage) => {
      if (message.scope === "commands.query") {
        const payload = message.payload as { snapshot?: unknown; requestId?: string };
        if (payload?.requestId && queryGenerations.get(payload.requestId) === paintGeneration)
          acceptPaint(payload.snapshot);
      }
      for (const handler of hostEventListeners.get(message.scope) ?? []) handler(message.payload);
    },
  } satisfies HostApi);

  connection.remote.ready({});

  window.addEventListener("beforeunload", () => {
    keyboardRelay.dispose();
    viewLifecycle.dispose();
  });
};

void start();
