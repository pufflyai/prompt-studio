import type {
  WebviewHostProps,
  WebviewKeyboardShortcut,
  WebviewKeyboardShortcutRequest,
} from "pst-api-contracts/extension-kernel";

export const HOST_READY_EVENT = "pstdio.extension.ready";
export const HOST_RUNTIME_ERROR_EVENT = "pstdio.extension.runtime-error";

export type ThemePreference = "dark" | "light";

export type WebviewSizing = "content-width" | "content-height" | "bounded-height";

export const sizesToContentHeight = (sizing?: WebviewSizing): sizing is "content-height" | "bounded-height" =>
  sizing === "content-height" || sizing === "bounded-height";

export type InitMessage = {
  visible?: boolean;
  keyboardShortcuts?: readonly WebviewKeyboardShortcut[];
  sizing?: WebviewSizing;
  moduleUrl: string;
  styles: string[];
  props: WebviewHostProps;
  theme: ThemePreference;
  themeVariables: Record<string, string>;
  /** CSS for theme-driven control styles (bevels, selection, scrollbars); see `collectThemeStyleRules`. */
  themeStyles?: string;
  /** Id of the extension that owns the view; exposed to the guest as `host.extensionId`. */
  extensionId: string;
};

export type ThemeUpdateMessage = {
  theme: ThemePreference;
  variables: Record<string, string>;
  styles?: string;
};

export type PropsUpdateMessage = {
  props: WebviewHostProps;
};

export type ReadyPayload = {
  meta?: Record<string, unknown>;
};

export type RuntimeErrorPayload = {
  message: string;
  stack?: string;
};

export type HostCapabilityReply =
  | { ok: true; value: unknown }
  | { ok: false; error: { code: string; message: string; data?: unknown } };

export type HostCapabilityRequest = {
  method: string;
  params?: unknown;
};

// Host-pushed event delivered into a guest webview. `scope` names the capability
// that produced it (e.g. "terminal.session"); guests subscribe per scope.
export type HostEventMessage = {
  scope: string;
  payload: unknown;
};

export type HostApi = {
  sizingUpdate?: (message: Pick<InitMessage, "sizing">) => void;
  visibilityUpdate: (visible: boolean) => void;
  keyboardUpdate: (shortcuts: readonly WebviewKeyboardShortcut[]) => void;
  restoreFocus: () => void;
  init: (message: InitMessage) => Promise<void>;
  themeUpdate: (message: ThemeUpdateMessage) => void;
  propsUpdate: (message: PropsUpdateMessage) => void;
  hostEvent: (message: HostEventMessage) => void;
};

export type WebviewPointerEvent = Pick<
  PointerEvent,
  | "clientX"
  | "clientY"
  | "button"
  | "buttons"
  | "pointerId"
  | "pointerType"
  | "isPrimary"
  | "ctrlKey"
  | "metaKey"
  | "altKey"
  | "shiftKey"
> & { type: "pointerdown" | "click" };

export type GuestApi = {
  dispatchShortcut: (request: WebviewKeyboardShortcutRequest) => Promise<void>;
  contentHeightChanged?: (height: number) => void;
  contentWidthChanged: (width: number) => void;
  dispatchPointerEvent: (event: WebviewPointerEvent) => void;
  dispatchKeyboardEvent: (event: import("pst-api-contracts").WebviewKeyboardEventParams) => Promise<void>;
  ready: (payload: ReadyPayload) => void;
  clientError: (payload: RuntimeErrorPayload & { causes: RuntimeErrorPayload[] }) => void;
  runtimeError: (payload: RuntimeErrorPayload & { causes?: RuntimeErrorPayload[] }) => void;
  call: (request: HostCapabilityRequest) => Promise<HostCapabilityReply>;
};

export type ExtensionViewDescriptor = {
  id: string;
  extensionId: string;
  label: string;
  slot?: string;
  target?: string;
  order?: number;
  webview: {
    moduleUrl: string;
    styles: string[];
    runtimeUrl: string;
    capabilities?: string[];
  };
};

export type {
  HostCapability,
  HostCapabilityRegistry,
  WebviewCapabilityDiagnostic,
  WebviewCapabilityDiagnosticCode,
  WebviewDeclarableCapability,
  WebviewHostCapability,
} from "./capabilities";
export {
  ALWAYS_AVAILABLE_WEBVIEW_CAPABILITIES,
  createHostCapabilityGate,
  parseWebviewCapabilityDeclaration,
  validateWebviewCapabilityDeclarations,
  validateWebviewCapabilityNames,
  WEBVIEW_DECLARABLE_CAPABILITIES,
  WEBVIEW_HOST_CAPABILITIES,
  WEBVIEW_HOST_CAPABILITY_VERSION,
} from "./capabilities";

// Module import failures include the private frame URL in both messages and stacks.
export const redactFramePaths = (value: string) =>
  value.replaceAll(/\/\.pc\/frames\/[\w-]+/g, "/.pc/frames/[Redacted]");

// encodeInto consumes whole code points and returns a UTF-16 index for slicing.
export const clipClientErrorText = (text: string) => {
  const value = redactFramePaths(text);
  if (value.length <= 2730) return value;
  const { read } = new TextEncoder().encodeInto(value, new Uint8Array(8192));
  return value.slice(0, read);
};
