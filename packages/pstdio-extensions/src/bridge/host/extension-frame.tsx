import type {
  WebviewHostProps,
  WebviewKeyboardShortcut,
  WebviewKeyboardShortcutRequest,
} from "pstdio-api-contracts/extension-kernel";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { host } from "rimless";
import type {
  ExtensionViewDescriptor,
  GuestApi,
  HostApi,
  HostCapabilityRegistry,
  HostCapabilityRequest,
  ThemePreference,
  WebviewCapabilityDiagnostic,
  WebviewPointerEvent,
} from "../contract";
import { createHostCapabilityGate, sizesToContentHeight, type WebviewSizing } from "../contract";
import { createWebviewHostProps } from "../contract/host-props";
import { normalizeRuntimeError } from "../normalize-error";
import { callFrameCapability, frameSizeCallbacks } from "./frame-capability";
import { createFrameConnectionLifetime } from "./frame-connection-lifetime";
import type { HostEventPublisher } from "./host-event-publisher";
import { extensionIframeAllow } from "./iframe-permissions";
import { collectChakraThemeVariables, resolveActiveTheme } from "./theme";
import { useFrameSizing } from "./use-frame-sizing";
import { useFrameTheme } from "./use-frame-theme";

export interface ExtensionFrameProps {
  /** Whether the owning presentation is visible. Hidden views retain their document. */
  visible?: boolean;
  keyboardShortcuts?: readonly WebviewKeyboardShortcut[];
  onShortcut?: (request: WebviewKeyboardShortcutRequest) => void | Promise<void>;
  sizing?: WebviewSizing;
  view: ExtensionViewDescriptor;
  props: Partial<WebviewHostProps> & Record<string, unknown>;
  theme: ThemePreference;
  /** Theme element owned by this view's workbench. Defaults to the document. */
  themeRoot?: () => HTMLElement | null;
  capabilities?: HostCapabilityRegistry;
  /** Private guest shortcut forwarding, outside extension capability grants. */
  onKeyboardEvent?: (event: import("pstdio-api-contracts").WebviewKeyboardEventParams) => void;
  /** Publisher whose emitted events are forwarded into the guest once connected. */
  hostEvents?: HostEventPublisher;
  /** Reports that a replaced browsing context needs a new connection. */
  onRestart?: () => void;
  onReady?: () => void;
  /** Reports a load or runtime failure. The frame draws no error UI; the caller shows the failure once. */
  onError?: (error: { message: string; stack?: string }) => void;
  onDiagnostics?: (diagnostics: WebviewCapabilityDiagnostic[]) => void;
  title?: string;
}

type GuestRemote = Pick<HostApi, "init" | "themeUpdate" | "propsUpdate"> & {
  visibilityUpdate?: HostApi["visibilityUpdate"];
  sizingUpdate?: HostApi["sizingUpdate"];
  hostEvent?: HostApi["hostEvent"];
  keyboardUpdate?: HostApi["keyboardUpdate"];
  restoreFocus?: HostApi["restoreFocus"];
};

const iframeStyle: CSSProperties = {
  border: 0,
  display: "block",
  flex: "1 1 0%",
  height: "100%",
  minHeight: 0,
  width: "100%",
};

// Before the first measurement a bounded guest needs room to lay out viewport-sized content.
const measuringIframeStyle: CSSProperties = { ...iframeStyle, flex: "none", height: "100dvh" };
const frameViewportStyle = (sizing: ExtensionFrameProps["sizing"], height: number) =>
  sizing === "bounded-height" && height === 0 ? measuringIframeStyle : iframeStyle;

const frameShellStyle: CSSProperties = {
  display: "flex",
  height: "100%",
  minHeight: 0,
  position: "relative",
  width: "100%",
};

export const EXTENSION_IFRAME_SANDBOX = "allow-scripts allow-forms allow-popups";
const NO_KEYBOARD_SHORTCUTS: WebviewKeyboardShortcut[] = [];
// Initialization runs after host.connect resolves.
const guestReady = () => {};

export const ExtensionFrame = (props: ExtensionFrameProps) => {
  const {
    view,
    props: extensionProps,
    theme,
    capabilities,
    onKeyboardEvent,
    keyboardShortcuts = NO_KEYBOARD_SHORTCUTS,
    onShortcut,
    hostEvents,
    onRestart,
    onReady,
    onError,
    onDiagnostics,
    title,
    sizing,
    visible = true,
  } = props;
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const remoteRef = useRef<GuestRemote | null>(null);
  const initializedRef = useRef(false);
  const sizingRef = useFrameSizing(sizing, initializedRef, remoteRef);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  // The connection belongs to one browsing context. Navigation keeps the iframe's
  // WindowProxy, so a different contentWindow means the runtime document is gone.
  const connectedWindowRef = useRef<Window | null>(null);
  const frameCurrentRef = useRef<() => boolean>(() => false);
  const connectionLifetimeRef = useRef<ReturnType<typeof createFrameConnectionLifetime> | null>(null);
  const propsRef = useRef(createWebviewHostProps(extensionProps));
  const themeRef = useRef(theme);
  const themeRootRef = useRef(props.themeRoot);
  themeRootRef.current = props.themeRoot;
  const capabilitiesRef = useRef(capabilities);
  const onKeyboardEventRef = useRef(onKeyboardEvent);
  const keyboardRef = useRef({ shortcuts: keyboardShortcuts, onShortcut });
  const hostEventsRef = useRef(hostEvents);
  const declaredCapabilitiesRef = useRef(view.webview.capabilities);
  const lifecycleRef = useRef({ onRestart, onReady, onError, onDiagnostics });
  // Bumped when the browser reloads the iframe (e.g. a DOM reparent while the Side
  // Panel floats). The bump remounts a fresh iframe so a single clean connection
  // owns the new browsing context.
  const [frameEpoch, setFrameEpoch] = useState(0);
  const frameKey = `${frameEpoch}\n${view.webview.runtimeUrl}\n${view.webview.moduleUrl}`;
  const [contentWidth, setContentWidth] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);

  propsRef.current = createWebviewHostProps(extensionProps);
  themeRef.current = theme;
  capabilitiesRef.current = capabilities;
  onKeyboardEventRef.current = onKeyboardEvent;
  keyboardRef.current = { shortcuts: keyboardShortcuts, onShortcut };
  hostEventsRef.current = hostEvents;
  declaredCapabilitiesRef.current = view.webview.capabilities;
  lifecycleRef.current = { onRestart, onReady, onError, onDiagnostics };

  // Keep one connection per browsing context across StrictMode and unstable parent props.
  // biome-ignore lint/correctness/useExhaustiveDependencies: frameEpoch remounts the iframe this effect reads through iframeRef.
  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;

    // Reinserting the iframe (a DOM move without moveBefore, or StrictMode's dev-only
    // remount of a moved host) replaces its browsing context with about:blank because
    // the src attribute is empty. This can happen before the runtime finishes loading,
    // so compare browsing contexts instead of counting loads. Remount a fresh iframe
    // and connection when the context changed.
    const onFrameLoad = () => {
      if (iframeRef.current !== iframe || iframe.contentWindow === connectedWindowRef.current) return;
      lifecycleRef.current.onRestart?.();
      setFrameEpoch((epoch) => epoch + 1);
    };
    iframe.addEventListener("load", onFrameLoad);
    const removeLoadListener = () => iframe.removeEventListener("load", onFrameLoad);
    const releaseFrame = () => {
      removeLoadListener();
      connectionLifetimeRef.current?.releaseIfDetached();
    };

    const connectedWindow = iframe.contentWindow;
    if (connectedWindow === connectedWindowRef.current) return releaseFrame;
    connectionLifetimeRef.current?.dispose();
    connectedWindowRef.current = connectedWindow;
    const isCurrent = () =>
      iframe.isConnected && iframeRef.current === iframe && iframe.contentWindow === connectedWindow;
    frameCurrentRef.current = isCurrent;
    const lifetime = createFrameConnectionLifetime(isCurrent);
    connectionLifetimeRef.current = lifetime;

    // Snapshot styles at connect time so subsequent parent re-renders that produce a
    // new array reference don't affect what we send in init.
    const stylesAtConnect = view.webview.styles;
    const moduleUrlAtConnect = view.webview.moduleUrl;

    const reportDiagnostics = (diagnostics: WebviewCapabilityDiagnostic[]) => {
      if (diagnostics.length > 0) lifecycleRef.current.onDiagnostics?.(diagnostics);
    };

    const createCapabilityGate = () =>
      createHostCapabilityGate({
        capabilities: capabilitiesRef.current ?? {},
        declaredCapabilities: declaredCapabilitiesRef.current,
        onDiagnostic: (diagnostic) => reportDiagnostics([diagnostic]),
      });

    reportDiagnostics(createCapabilityGate().diagnostics);

    const hostApi = {
      dispatchShortcut: async (request: WebviewKeyboardShortcutRequest) => {
        if (!iframe.isConnected || iframeRef.current !== iframe || document.activeElement !== iframe) return;
        if (
          !keyboardRef.current.shortcuts.some(
            (shortcut) => shortcut.id === request.id && (!request.nested || shortcut.entry),
          )
        )
          return;
        await keyboardRef.current.onShortcut?.(request);
      },
      dispatchPointerEvent: (event: WebviewPointerEvent) => {
        if (iframeRef.current !== iframe || !iframe.isConnected) return;
        if (event.type !== "pointerdown" && event.type !== "click") return;
        const bounds = iframe.getBoundingClientRect();
        if (!bounds.width || !bounds.height) return;
        // Outside-interaction layers need the host iframe as their target, including
        // when the iframe belongs to the menu itself. Guest DOM stays sandboxed.
        iframe.dispatchEvent(
          new PointerEvent(event.type, {
            ...event,
            bubbles: true,
            composed: true,
            cancelable: true,
            clientX: bounds.left + event.clientX * (bounds.width / iframe.clientWidth),
            clientY: bounds.top + event.clientY * (bounds.height / iframe.clientHeight),
          }),
        );
      },
      ...frameSizeCallbacks(sizingRef, setContentHeight, setContentWidth, visibleRef),
      dispatchKeyboardEvent: async (event: import("pstdio-api-contracts").WebviewKeyboardEventParams) => {
        if (onKeyboardEventRef.current) return onKeyboardEventRef.current(event);
        document.dispatchEvent(new KeyboardEvent("keydown", { ...event, bubbles: true, cancelable: true }));
      },
      ready: guestReady,
      runtimeError: (payload: { message: string; stack?: string }) => {
        if (isCurrent()) lifecycleRef.current.onError?.(payload);
      },
      call: (request: HostCapabilityRequest) =>
        callFrameCapability(iframe, iframeRef.current, connectedWindow, () => createCapabilityGate().call(request)),
    } satisfies GuestApi;

    const connect = () => {
      initializedRef.current = false;
      remoteRef.current = null;

      const connection = host.connect(iframe, hostApi);
      // A sandboxed iframe without allow-same-origin posts messages with origin "null".
      // Leaving the iframe src attribute empty lets rimless validate the guest by
      // contentWindow identity while still loading the API-owned runtime document.
      iframe.contentWindow?.location.replace(view.webview.runtimeUrl);

      connection
        .then(async (conn) => {
          if (!lifetime.attach(conn)) return;
          const remote = conn.remote as GuestRemote;
          remoteRef.current = remote;
          hostEventsRef.current?.bind((message) => remote.hostEvent?.(message), isCurrent);

          const initialProps = propsRef.current;
          await remote.init({
            visible: visibleRef.current,
            keyboardShortcuts: keyboardRef.current.shortcuts,
            sizing: sizingRef.current,
            moduleUrl: moduleUrlAtConnect,
            styles: stylesAtConnect,
            props: initialProps,
            theme: resolveActiveTheme(themeRef.current, themeRootRef.current?.()),
            themeVariables: collectChakraThemeVariables(themeRootRef.current?.()),
            extensionId: view.extensionId,
          });
          if (!isCurrent()) return;
          initializedRef.current = true;
          await remote.sizingUpdate?.({ sizing: sizingRef.current });
          await remote.visibilityUpdate?.(visibleRef.current);
          // Props can change while the guest imports or mounts asynchronously.
          if (propsRef.current !== initialProps) await remote.propsUpdate({ props: propsRef.current });
          await remote.keyboardUpdate?.(keyboardRef.current.shortcuts);
          if (isCurrent()) lifecycleRef.current.onReady?.();
        })
        .catch((error) => {
          if (isCurrent()) lifecycleRef.current.onError?.(normalizeRuntimeError(error));
        });
    };

    connect();

    return releaseFrame;
  }, [frameEpoch, view.extensionId, view.webview.runtimeUrl, view.webview.moduleUrl, view.webview.styles]);

  useEffect(() => {
    if (initializedRef.current) remoteRef.current?.keyboardUpdate?.(keyboardShortcuts);
  }, [keyboardShortcuts]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: replacing the browsing context replaces the focus listener.
  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;
    const restoreFocus = () => remoteRef.current?.restoreFocus?.();
    iframe.addEventListener("focus", restoreFocus);
    return () => iframe.removeEventListener("focus", restoreFocus);
  }, [frameEpoch]);

  // Re-renders may hand the frame a fresh publisher (renderers rebuild their
  // capability context per render); route it to the live connection.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a replacement browsing context releases the old guest's ownership.
  useEffect(() => {
    const remote = remoteRef.current;
    if (remote) hostEvents?.bind((message) => remote.hostEvent?.(message), frameCurrentRef.current);
    // Register cleanup before the asynchronous handshake completes. A stable
    // publisher does not rerun this effect when the remote becomes available.
    return () => hostEvents?.unbind();
  }, [hostEvents, frameKey]);

  useEffect(() => {
    if (!initializedRef.current) return;
    remoteRef.current?.propsUpdate({ props: createWebviewHostProps(extensionProps) });
  }, [extensionProps]);

  useEffect(() => {
    void remoteRef.current?.visibilityUpdate?.(visible);
  }, [visible]);

  useFrameTheme({ theme, themeRoot: themeRootRef, initialized: initializedRef, remote: remoteRef });

  return (
    <div
      style={{
        ...frameShellStyle,
        width: sizing === "content-width" ? contentWidth : "100%",
        height: sizesToContentHeight(sizing) ? contentHeight : "100%",
        overflow: sizing === "bounded-height" ? "hidden" : undefined,
      }}
    >
      <iframe
        // A new runtime or module needs its own browsing context and bridge handshake.
        key={frameKey}
        ref={iframeRef}
        title={title ?? view.label}
        allow={extensionIframeAllow(view.webview.capabilities)}
        sandbox={EXTENSION_IFRAME_SANDBOX}
        // Match the host theme so the empty/loading iframe paints the right canvas
        // instead of flashing the default light background while the guest connects.
        style={{ ...frameViewportStyle(sizing, contentHeight), colorScheme: theme }}
        onError={() => {
          lifecycleRef.current.onError?.({ message: `Failed to load extension runtime at ${view.webview.runtimeUrl}` });
        }}
      />
    </div>
  );
};
