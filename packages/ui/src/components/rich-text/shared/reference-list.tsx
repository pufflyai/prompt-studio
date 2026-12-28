import { Box, Icon, Text, useSlotRecipe } from "@chakra-ui/react";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { FileText } from "lucide-react";
import { Fragment, type RefObject, useEffect, useId, useLayoutEffect, useRef } from "react";
import { PaletteGroupLabel } from "@/components/command-palette/palette-list";
import { ListRow } from "@/components/list-row/list-row";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { resolveIconComponent } from "@/utils/resolve-icon-component";
import type { ReferenceOption } from "./reference-results";
import { useComposerMenuPosition } from "./use-composer-menu-position";
import { useTypeaheadScope } from "./use-typeahead-scope";

interface ReferenceListProps {
  anchor: RefObject<HTMLElement | null>;
  /** Chooses the highlighted row. Empty while no row can be chosen. */
  pick: RefObject<(() => void) | undefined>;
  options: ReferenceOption[];
  pending: boolean;
  more?: () => void;
  selectedIndex: number | null;
  onSelect: (option: ReferenceOption) => void;
  onHighlight: (index: number) => void;
}

export const ReferenceList = (props: ReferenceListProps) => {
  const { anchor, pick, options, pending, more, selectedIndex, onSelect, onHighlight } = props;
  const [editor] = useLexicalComposerContext();
  const menu = useComposerMenuPosition();
  const active = useTypeaheadScope(anchor);
  const menuId = useId();
  const styles = useSlotRecipe({ key: "menu" })({ variant: "references" });
  const viewport = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = viewport.current;
    if (element && element.clientHeight > 0 && element.scrollHeight <= element.clientHeight) more?.();
  }, [more]);
  // Lexical briefly detaches its anchor when an editor update repositions the caret.
  // Browsers reset descendant scroll offsets on detach, even when the query stayed the same.
  const scroll = useRef(0);
  useLayoutEffect(() => {
    const target = anchor.current;
    const element = viewport.current;
    if (!target || !element) return;
    const restore = new MutationObserver(() => {
      if (target.isConnected && element.scrollTop === 0 && scroll.current) element.scrollTop = scroll.current;
    });
    restore.observe(target, { attributes: true, attributeFilter: ["id"] });
    return () => restore.disconnect();
  }, [anchor]);

  const highlighted = options[selectedIndex ?? -1];
  useLayoutEffect(() => {
    if (!highlighted || pending) return;
    pick.current = () => onSelect(highlighted);
    return () => {
      pick.current = undefined;
    };
  }, [highlighted, onSelect, pending, pick]);
  const last = useRef<{ options: ReferenceOption[]; highlighted?: ReferenceOption }>(undefined);
  useLayoutEffect(() => {
    // Another page may insert rows before a highlighted result in a later group.
    const previous = last.current;
    if (previous?.highlighted && previous.options !== options && !pending) {
      const index = options.indexOf(previous.highlighted);
      if (index >= 0 && index !== selectedIndex) {
        previous.highlighted.ref?.current?.scrollIntoView({ block: "nearest" });
        // Following the same row to its new position must not request another page.
        if (viewport.current) scroll.current = viewport.current.scrollTop;
        onHighlight(index);
        return;
      }
    }
    last.current = { options, highlighted };
    const root = editor.getRootElement();
    const row = highlighted?.ref?.current;
    if (pending) scroll.current = 0;
    if (row && active && !pending) root?.setAttribute("aria-activedescendant", row.id);
    else root?.removeAttribute("aria-activedescendant");
    if (previous?.highlighted !== highlighted) highlighted?.ref?.current?.scrollIntoView({ block: "nearest" });
  }, [editor, active, highlighted, options, pending, selectedIndex, onHighlight]);

  return (
    <Box ref={menu} css={styles.content} position="fixed" data-reference-menu="" aria-busy={pending}>
      <ScrollArea
        viewportRef={viewport}
        maxH="var(--composer-menu-height)"
        showHorizontalScrollbar={false}
        viewportProps={{
          onScroll: ({ currentTarget }) => {
            if (scroll.current === currentTarget.scrollTop) return;
            scroll.current = currentTarget.scrollTop;
            if (currentTarget.scrollHeight - currentTarget.scrollTop - currentTarget.clientHeight < 100) more?.();
          },
        }}
      >
        {!options.length && <Text role="status">{pending ? "Searching…" : "No matching resources"}</Text>}
        {options.map((option, index) => {
          const { group, description, label, icon, rowIcon, detail } = option.suggestion;
          const previous = options[index - 1]?.suggestion;
          const heading = group ?? description;
          return (
            <Fragment key={option.key}>
              {heading !== (previous?.group ?? previous?.description) && <PaletteGroupLabel label={heading} />}
              <ListRow
                variant="full-width"
                id={active ? `typeahead-item-${index}` : `${menuId}-typeahead-item-${index}`}
                ref={option.setRefElement}
                label={label}
                description={detail}
                icon={rowIcon ?? <Icon as={resolveIconComponent(icon ?? "") ?? FileText} boxSize="3.5" aria-hidden />}
                aria-label={label}
                aria-disabled={pending}
                tabIndex={-1}
                isSelected={selectedIndex === index}
                data-searchable-menu-row=""
                onMouseDown={(event) => event.preventDefault()}
                onPointerMove={() => !pending && onHighlight(index)}
                onActivate={() => !pending && onSelect(option)}
              />
            </Fragment>
          );
        })}
      </ScrollArea>
    </Box>
  );
};
