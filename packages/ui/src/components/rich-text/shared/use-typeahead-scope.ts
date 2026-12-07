import { type RefObject, useId, useLayoutEffect } from "react";
import { useUiScope } from "@/utils/ui-scope";

/** Lexical supplies the body anchor; keep that anchor under the editor's visibility ownership. */
export const useTypeaheadScope = (anchor: RefObject<HTMLElement | null>, label?: string) => {
  const active = useUiScope()?.active ?? true;
  const inactiveId = useId();
  useLayoutEffect(() => {
    const element = anchor.current;
    if (!element) return;
    element.hidden = !active;
    element.inert = !active;
    if (active && element.id === inactiveId) element.id = "typeahead-menu";
    const repairAttributes = () => {
      if (!active && element.id !== inactiveId) element.id = inactiveId;
      if (label && element.getAttribute("aria-label") !== label) element.setAttribute("aria-label", label);
    };
    repairAttributes();
    if (active && !label) return;
    // Lexical rewrites the anchor attributes on reposition. See ADR 0117.
    const observer = new MutationObserver(repairAttributes);
    observer.observe(element, { attributes: true, attributeFilter: ["id", "aria-label"] });
    return () => observer.disconnect();
  }, [anchor, active, inactiveId, label]);
  return active;
};
