import type { ReactElement, ReactNode } from "react";
import { act, create, type ReactTestInstance } from "react-test-renderer";

/** React reads this flag to know `act` wraps updates. */
const actGlobal = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };

/**
 * Keyboard tests without a browser DOM. Host elements render through react-test-renderer; elements with refs get a
 * small node that records focus, so a test can follow `document.activeElement` while it presses keys. Events bubble
 * through host ancestors like React's synthetic events.
 *
 * Emotion loads its server build when no document exists at import, and that build drops refs on Chakra elements.
 * Assert real focus moves with plain elements; for Chakra components assert tab stops, ARIA state and callbacks.
 */

interface FakeNode {
  label: string | undefined;
  isConnected: boolean;
  ownerDocument: FakeDocument;
  focus: () => void;
  blur: () => void;
  contains: (other: unknown) => boolean;
  closest: () => null;
  scrollIntoView: () => void;
  getBoundingClientRect: () => DOMRect;
  addEventListener: () => void;
  removeEventListener: () => void;
  setAttribute: () => void;
  removeAttribute: () => void;
  hasAttribute: () => boolean;
  getAttribute: () => null;
  querySelector: () => null;
  querySelectorAll: () => never[];
  getClientRects: () => never[];
  dataset: Record<string, string>;
  style: Record<string, string>;
}

interface FakeDocument {
  activeElement: FakeNode | FakeDocument["body"] | null;
  body: { label: undefined; nodeType: number; children: unknown[] };
}

const textOf = (children: ReactNode): string | undefined => {
  if (typeof children === "string" || typeof children === "number") return String(children);
  if (Array.isArray(children)) {
    const parts = children.map(textOf).filter(Boolean);
    return parts.length ? parts.join("") : undefined;
  }
  return undefined;
};

const labelOfProps = (props: Record<string, unknown>) =>
  (props["aria-label"] as string | undefined) ?? textOf(props.children as ReactNode);

const instanceText = (instance: ReactTestInstance | string): string =>
  typeof instance === "string" ? instance : instance.children.map(instanceText).join("");

export const labelOf = (instance: ReactTestInstance) =>
  (instance.props["aria-label"] as string | undefined) ?? instanceText(instance);

const isHost = (instance: ReactTestInstance) => typeof instance.type === "string";

export const renderWithFocus = async (element: ReactElement) => {
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  // Portals render into the body; the test renderer appends their children here.
  const body = { label: undefined, nodeType: 1, children: [] as unknown[] };
  let active: FakeNode | typeof body = body;
  let renderer: ReturnType<typeof create> | undefined;
  // Overlay machines (tooltips, menus) look elements up and listen on the document; nothing is ever found.
  const document: FakeDocument = Object.assign(new EventTarget(), {
    nodeType: 9,
    body,
    getElementById: () => null,
    getRootNode: () => document,
    hasFocus: () => true,
    querySelector: () => null,
    querySelectorAll: () => [],
  }) as unknown as FakeDocument;
  Object.defineProperty(document, "activeElement", {
    // Like a browser, focus falls back to the body once the focused element leaves the page.
    get() {
      if (active === body || !renderer) return active;
      const label = active.label;
      return renderer.root.findAll(isHost).some((instance) => labelOf(instance) === label) ? active : body;
    },
    set(node: FakeNode | null) {
      active = node ?? body;
    },
  });
  const window = Object.assign(new EventTarget(), {
    document,
    HTMLElement: class {},
    setTimeout,
    clearTimeout,
    requestAnimationFrame: (callback: () => void) => setTimeout(callback, 0),
    cancelAnimationFrame: clearTimeout,
    matchMedia: () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }),
  });
  Object.assign(document, { defaultView: window });
  Object.defineProperty(globalThis, "window", { configurable: true, value: window });
  const previousGlobals = {
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
    ResizeObserver: globalThis.ResizeObserver,
    MutationObserver: globalThis.MutationObserver,
  };
  class Observer {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  globalThis.requestAnimationFrame ??= window.requestAnimationFrame as unknown as typeof requestAnimationFrame;
  globalThis.cancelAnimationFrame ??= window.cancelAnimationFrame as unknown as typeof cancelAnimationFrame;
  globalThis.ResizeObserver ??= Observer as unknown as typeof ResizeObserver;
  globalThis.MutationObserver ??= Observer as unknown as typeof MutationObserver;
  Object.defineProperty(globalThis, "document", { configurable: true, value: document });
  const nodes: FakeNode[] = [];
  const nodeFor = (label: string | undefined) => {
    const node: FakeNode = {
      label,
      isConnected: true,
      ownerDocument: document,
      focus: () => {
        document.activeElement = node;
      },
      blur: () => {
        if (document.activeElement === node) document.activeElement = body;
      },
      contains: (other) => other === node,
      closest: () => null,
      scrollIntoView: () => undefined,
      getBoundingClientRect: () =>
        ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }) as DOMRect,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      setAttribute: () => undefined,
      removeAttribute: () => undefined,
      hasAttribute: () => false,
      getAttribute: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      getClientRects: () => [],
      dataset: {},
      style: {},
    };
    nodes.push(node);
    return node;
  };

  const previousAct = actGlobal.IS_REACT_ACT_ENVIRONMENT;
  actGlobal.IS_REACT_ACT_ENVIRONMENT = true;
  await act(async () => {
    renderer = create(element, {
      createNodeMock: (node) => nodeFor(labelOfProps(node.props as Record<string, unknown>)),
    });
  });

  const root = () => {
    if (!renderer) throw new Error("The view has not rendered");
    return renderer.root;
  };
  const hosts = () => root().findAll(isHost);
  const byRole = (role: string) => hosts().filter((instance) => instance.props.role === role);
  const byLabel = (label: string) => {
    const matches = hosts().filter(
      (instance) => labelOf(instance) === label && (instance.props.onKeyDown || instance.props.tabIndex !== undefined),
    );
    // The innermost match: a list whose only child is the item shares the item's text.
    const match = matches.at(-1);
    if (!match) throw new Error(`No focusable element labelled ${label}`);
    return match;
  };
  const nodeOf = (label: string) => nodes.filter((node) => node.label === label).at(-1) ?? nodeFor(label);

  const bubble = (target: ReactTestInstance, handler: string, event: Record<string, unknown>) => {
    let stopped = false;
    event.stopPropagation = () => {
      stopped = true;
    };
    for (let instance: ReactTestInstance | null = target; instance && !stopped; instance = instance.parent) {
      const listener = instance.props?.[handler];
      if (!isHost(instance) || typeof listener !== "function") continue;
      listener({ ...event, currentTarget: instance === target ? event.target : { label: labelOf(instance) } });
    }
  };

  const focus = async (label: string) => {
    const target = byLabel(label);
    const node = nodeOf(label);
    const previous = document.activeElement;
    // Like a browser, the element losing focus gets a blur that names where focus went.
    const previousTarget =
      previous && previous !== node && previous !== body
        ? hosts().find((instance) => labelOf(instance) === previous.label && instance.props.onBlur)
        : undefined;
    await act(async () => {
      if (previousTarget) bubble(previousTarget, "onBlur", { target: previous, relatedTarget: node });
      node.focus();
      bubble(target, "onFocusCapture", { target: node });
      bubble(target, "onFocus", { target: node });
    });
  };

  const press = async (label: string, key: string, modifiers: { shiftKey?: boolean; altKey?: boolean } = {}) => {
    await focus(label);
    const target = byLabel(label);
    let defaultPrevented = false;
    const event = {
      key,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      ...modifiers,
      target: nodeOf(label),
      nativeEvent: { isComposing: false },
      preventDefault: () => {
        defaultPrevented = true;
        event.defaultPrevented = true;
      },
      defaultPrevented,
    };
    await act(async () => {
      bubble(target, "onKeyDownCapture", event);
      bubble(target, "onKeyDown", event);
    });
    return event.defaultPrevented;
  };

  return {
    /** Host elements of a tag, such as `tr`. */
    byTag: (tag: string) => hosts().filter((instance) => instance.type === tag),
    byRole,
    byLabel,
    focus,
    press,
    /** Labels of elements with `role` that are in the Tab order. */
    tabStops: (role: string) =>
      byRole(role)
        .filter((instance) => instance.props.tabIndex === 0)
        .map(labelOf),
    focusedLabel: () => document.activeElement?.label,
    update: async (next: ReactElement) => {
      await act(async () => renderer?.update(next));
    },
    unmount: async () => {
      await act(async () => renderer?.unmount());
      // Let frames that overlay machines scheduled while mounted run against the fake document.
      await new Promise((resolve) => setTimeout(resolve, 5));
      actGlobal.IS_REACT_ACT_ENVIRONMENT = previousAct;
      if (previousDocument) Object.defineProperty(globalThis, "document", previousDocument);
      else Reflect.deleteProperty(globalThis, "document");
      Object.assign(globalThis, previousGlobals);
      if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow);
      else Reflect.deleteProperty(globalThis, "window");
    },
  };
};
