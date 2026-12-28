import type { ReactNode } from "react";

export interface ViewElement {
  name: string;
  props: Record<string, unknown>;
}

const fragment = Symbol.for("react.fragment");

const describe = (type: unknown) => {
  if (typeof type === "string")
    return `<${type}> is not a built-in component. Use a webview for your own HTML: defineView with kind "webview"`;
  const { displayName, name } = type as { displayName?: string; name?: string };
  return `${displayName || name || "This component"} is not a built-in component. Your own components are not rendered here; call yours as a function`;
};

/** List the built-in components in a layout. Read the elements directly, so that an extension without JSX needs no React. */
export const readElements = (nodes: ReactNode, allowed: readonly string[], place: string): ViewElement[] => {
  if (nodes === null || nodes === undefined || typeof nodes === "boolean" || nodes === 0) return [];
  if (typeof nodes === "string" && !nodes.trim()) return [];
  if (typeof nodes !== "object") throw new Error(`Text "${nodes}" cannot be placed in ${place}`);
  if (Symbol.iterator in nodes) return [...nodes].flatMap((node) => readElements(node, allowed, place));
  const { type, props } = nodes as { type?: unknown; props?: Record<string, unknown> };
  if (!type || !props) throw new Error(`Expected built-in components in ${place}`);
  if (type === fragment) return readElements(props.children as ReactNode, allowed, place);
  const name = (type as { viewElement?: string }).viewElement;
  if (!name) throw new Error(`${describe(type)} (in ${place})`);
  if (!allowed.includes(name)) throw new Error(`${name} cannot be placed in ${place}. Expected ${allowed.join(", ")}`);
  return [{ name, props }];
};
