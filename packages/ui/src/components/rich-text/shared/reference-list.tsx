import { Box, chakra, Icon, Text, useSlotRecipe } from "@chakra-ui/react";
import { FileText } from "lucide-react";
import { Fragment, type RefObject, useEffect, useId, useLayoutEffect, useRef } from "react";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { resolveIconComponent } from "@/utils/resolve-icon-component";
import type { ReferenceOption } from "./reference-menu-plugin";
import { useComposerMenuPosition } from "./use-composer-menu-position";
import { useTypeaheadScope } from "./use-typeahead-scope";

interface ReferenceListProps {
  anchor: RefObject<HTMLElement | null>;
  options: ReferenceOption[];
  pending: boolean;
  more?: () => void;
  selectedIndex: number | null;
  onSelect: (option: ReferenceOption) => void;
  onHighlight: (index: number) => void;
}

export const ReferenceList = (props: ReferenceListProps) => {
  const { anchor, options, pending, more, selectedIndex, onSelect, onHighlight } = props;
  const menu = useComposerMenuPosition();
  const active = useTypeaheadScope(anchor);
  const menuId = useId();
  const styles = useSlotRecipe({ key: "menu" })({ variant: "commands" });
  const viewport = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = viewport.current;
    if (element && element.clientHeight > 0 && element.scrollHeight <= element.clientHeight) more?.();
  }, [more]);
  const highlighted = options[selectedIndex ?? -1];
  const last = useRef<{ options: ReferenceOption[]; highlighted?: ReferenceOption }>(undefined);
  useLayoutEffect(() => {
    // Another page may insert rows before a highlighted result in a later group.
    const previous = last.current;
    if (previous?.highlighted && previous.options !== options && !pending) {
      const index = options.indexOf(previous.highlighted);
      if (index >= 0 && index !== selectedIndex) {
        onHighlight(index);
        return;
      }
    }
    last.current = { options, highlighted };
    if (previous?.highlighted !== highlighted) highlighted?.ref?.current?.scrollIntoView({ block: "nearest" });
  }, [highlighted, options, pending, selectedIndex, onHighlight]);

  return (
    <Box
      ref={menu}
      css={styles.content}
      position="fixed"
      minW="0"
      maxW="none"
      zIndex="popover"
      data-reference-menu=""
      aria-busy={pending}
    >
      <ScrollArea
        viewportRef={viewport}
        maxH="var(--composer-menu-height)"
        showHorizontalScrollbar={false}
        viewportProps={{
          onScroll: ({ currentTarget }) => {
            if (currentTarget.scrollHeight - currentTarget.scrollTop - currentTarget.clientHeight < 100) more?.();
          },
        }}
      >
        {!options.length && (
          <Text role="status" px="sm" py="xs" color="fg.muted">
            {pending ? "Searching…" : "No matching resources"}
          </Text>
        )}
        {options.map((option, index) => {
          const { group, description, label, icon, shorthand } = option.suggestion;
          const previous = options[index - 1]?.suggestion;
          const heading = group ?? description;
          const title =
            shorthand && label.startsWith(shorthand) && label !== shorthand
              ? label.slice(shorthand.length).replace(/^\s*[·—:-]?\s*/, "")
              : label;
          return (
            <Fragment key={option.key}>
              {heading !== (previous?.group ?? previous?.description) && (
                <Text px="sm" pt="xs" pb="2xs" textStyle="label/XS/medium" color="fg.muted" truncate>
                  {heading}
                </Text>
              )}
              <chakra.button
                id={active ? `typeahead-item-${index}` : `${menuId}-typeahead-item-${index}`}
                ref={option.setRefElement}
                role="option"
                type="button"
                aria-label={label}
                aria-disabled={pending}
                tabIndex={-1}
                css={styles.item}
                py="2xs"
                minH="0"
                aria-selected={selectedIndex === index}
                data-searchable-menu-row=""
                data-highlighted={selectedIndex === index ? "" : undefined}
                onMouseDown={(event) => event.preventDefault()}
                onPointerMove={() => !pending && onHighlight(index)}
                onClick={() => !pending && onSelect(option)}
              >
                <Icon as={resolveIconComponent(icon ?? "") ?? FileText} boxSize="3.5" flexShrink="0" aria-hidden />
                {shorthand && title !== label && (
                  <Text as="span" color="fg.muted" flexShrink="0">
                    {shorthand}
                  </Text>
                )}
                <Text as="span" truncate>
                  {title}
                </Text>
              </chakra.button>
            </Fragment>
          );
        })}
      </ScrollArea>
    </Box>
  );
};
