import type { SurfaceElement } from "pst-api-contracts/extension-kernel";
import { Children, Fragment, isValidElement, type ReactNode } from "react";
import { resourceMenuSlotRef } from "../define-contribution";
import { actionLayout, type Layout } from "./layout";

type Props<K extends SurfaceElement["kind"]> = Omit<Extract<SurfaceElement, { kind: K }>, "kind">;
type ActionProps = Omit<Props<"action">, "slot" | "layout"> & {
  slot?: Props<"action">["slot"];
  children?: Layout<"action">;
};
type ResourceProps = Props<"resource"> & { children: ReactNode };

// These elements are interpreted in the extension service, never invoked by a privileged React root.
export const Action = (_props: ActionProps) => null;
export const ResourceActions = (_props: ResourceProps) => null;
export const ViewPanel = (_props: Props<"panel">) => null;

const actionElement = (input: ActionProps, target?: ActionProps["slot"]): SurfaceElement => {
  const { children: layout, slot, ...props } = input;
  if (!!target === !!slot) throw new Error("An action needs one slot or one ResourceActions parent");
  return { ...props, kind: "action", slot: target ?? slot!, layout: actionLayout(layout) };
};

const collect = (nodes: ReactNode, elements: SurfaceElement[], target?: ActionProps["slot"]) => {
  Children.forEach(nodes, (child) => {
    if (child === null) return;
    if (!isValidElement(child)) throw new Error("Expected a surface element");
    if (child.type === Fragment) return collect((child.props as { children: ReactNode }).children, elements, target);
    if (child.type === Action) {
      elements.push(actionElement(child.props as ActionProps, target));
      return;
    }
    if (target) throw new Error("ResourceActions only accepts actions");
    if (child.type === ResourceActions) {
      const { children, ...props } = child.props as ResourceProps;
      elements.push({ ...props, kind: "resource" });
      collect(children, elements, resourceMenuSlotRef(props.resource, props.id));
      return;
    }
    if (child.type === ViewPanel) {
      elements.push({ ...(child.props as Props<"panel">), kind: "panel" });
      return;
    }
    throw new Error("Unsupported surface element");
  });
};

/** Place live actions and rich views without coupling their handlers to the workbench layout. */
export const composeSurface = (children: ReactNode): SurfaceElement[] => {
  const elements: SurfaceElement[] = [];
  collect(children, elements);
  return elements;
};
