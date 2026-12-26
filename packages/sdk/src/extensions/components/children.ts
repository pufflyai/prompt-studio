import { Children, isValidElement, type ReactElement, type ReactNode } from "react";

// A template can hold only elements. Spaces between them and failed `count && <Action />`
// conditions have nothing to place, so they do not fail the import.
export const forEachElement = (nodes: ReactNode, expected: string, visit: (element: ReactElement) => void) =>
  Children.forEach(nodes, (child) => {
    if (child === null || child === 0 || (typeof child === "string" && !child.trim())) return;
    if (!isValidElement(child)) throw new Error(`Text "${child}" cannot be placed here. Expected ${expected}.`);
    visit(child);
  });

export const unsupported = ({ type }: ReactElement, expected: string) => {
  if (typeof type === "string")
    return new Error(`Unsupported <${type}>. Expected ${expected}. Use an isolated React entry for custom DOM.`);
  const { displayName, name } = type as { displayName?: string; name?: string };
  const component = displayName || name || "component";
  return new Error(
    `Unsupported ${component}. Expected ${expected}. Wrapper components are not rendered; call yours as a function.`,
  );
};
