import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { useLayoutEffect, useRef } from "react";

// Lexical's anchor follows the token. Keep the menu outside the whole editor, even as the query wraps.
export const useComposerMenuPosition = () => {
  const [editor] = useLexicalComposerContext();
  const menu = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = editor.getRootElement();
    const field = root?.closest(".ps-chat-composer__input") ?? root;
    const popup = menu.current;
    const view = field?.ownerDocument.defaultView;
    if (!root || !field || !popup || !view) return;
    // The portaled listbox belongs to this editor even inside a dismissible reply popover.
    const expanded = root.getAttribute("aria-expanded");
    root.setAttribute("aria-expanded", "true");
    const position = () => {
      const rect = field.getBoundingClientRect();
      const gap = 8;
      const above = rect.top - gap;
      const below = view.innerHeight - rect.bottom - gap;
      const opensUp = above >= below;
      const available = Math.max(0, (opensUp ? above : below) - gap);
      const width = Math.min(Math.max(rect.width, 280), 440, view.innerWidth - 2 * gap);
      const left = Math.max(gap, Math.min(rect.left, view.innerWidth - width - gap));
      Object.assign(popup.style, {
        left: `${left}px`,
        width: `${width}px`,
        top: opensUp ? "auto" : `${rect.bottom + gap}px`,
        bottom: opensUp ? `${view.innerHeight - above}px` : "auto",
      });
      popup.style.setProperty("--composer-menu-height", `${Math.min(384, available)}px`);
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(field);
    view.addEventListener("resize", position);
    view.addEventListener("scroll", position, true);
    return () => {
      if (expanded === null) root.removeAttribute("aria-expanded");
      else root.setAttribute("aria-expanded", expanded);
      observer.disconnect();
      view.removeEventListener("resize", position);
      view.removeEventListener("scroll", position, true);
    };
  }, [editor]);
  return menu;
};
