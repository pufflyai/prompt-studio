import { Box, Flex, Icon, Text } from "@chakra-ui/react";
import { LexicalTypeaheadMenuPlugin, type MenuTextMatch } from "@lexical/react/LexicalTypeaheadMenuPlugin";
import { $addUpdateTag, $getSelection, $isParagraphNode, $isRangeSelection, HISTORY_MERGE_TAG } from "lexical";
import { Code2, Image as ImageIcon, Minus, Table2 } from "lucide-react";
import { type ElementType, type RefObject, useContext, useEffect, useId, useState } from "react";
import * as ReactDOM from "react-dom";
import { MarkdownImageFilesContext } from "../../shared/markdown-image-files";
import { useTypeaheadScope } from "../../shared/use-typeahead-scope";
import { MarkdownImageUrlDialog } from "./markdown-image-url-dialog";
import { $replaceSlashWithBlock } from "./slash-command-blocks";
import { useMarkdownImagePicker } from "./use-markdown-image-picker";

interface SlashCommandOption {
  id: "table" | "image" | "code" | "divider";
  key: string;
  label: string;
  iconComponent: ElementType;
  setRefElement: (element: HTMLElement | null) => void;
}

const commandDefinitions: Array<Omit<SlashCommandOption, "key" | "setRefElement">> = [
  { id: "table", label: "Table", iconComponent: Table2 },
  { id: "image", label: "Image", iconComponent: ImageIcon },
  { id: "code", label: "Code block", iconComponent: Code2 },
  { id: "divider", label: "Divider", iconComponent: Minus },
];

const slashTrigger = (text: string): MenuTextMatch | null => {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return null;
  const anchorNode = selection.anchor.getNode();
  if (!$isParagraphNode(anchorNode.getParent()) || anchorNode.getPreviousSibling()) return null;

  const match = /^\/([a-z ]*)$/i.exec(text);
  if (!match) return null;

  return {
    leadOffset: 0,
    matchingString: match[1] ?? "",
    replaceableString: match[0],
  };
};

interface SlashCommandMenuProps {
  anchor: RefObject<HTMLElement | null>;
  options: SlashCommandOption[];
  selectedIndex: number | null;
  onSelect: (option: SlashCommandOption, index: number) => void;
  onHighlight: (index: number) => void;
}

const SlashCommandMenu = (props: SlashCommandMenuProps) => {
  useTypeaheadScope(props.anchor);
  const { options, selectedIndex, onSelect, onHighlight } = props;
  const menuId = useId();

  useEffect(() => {
    document.getElementById(`${menuId}-${selectedIndex}`)?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex, menuId]);

  return (
    <Box
      role="listbox"
      aria-label="Insert content"
      position="absolute"
      zIndex="popover"
      layerStyle="modal"
      minWidth="13rem"
      overflow="hidden"
      paddingY="2xs"
    >
      <Text paddingX="sm" paddingY="2xs" color="fg.muted" textStyle="label/S/medium">
        Insert
      </Text>
      {options.length === 0 ? (
        <Text padding="sm" color="fg.muted" textStyle="paragraph/S/regular">
          No matching commands
        </Text>
      ) : null}
      {options.map((option, index) => {
        const selected = selectedIndex === index;
        return (
          <Flex
            key={option.id}
            ref={option.setRefElement}
            id={`${menuId}-${index}`}
            role="option"
            aria-selected={selected}
            alignItems="center"
            gap="xs"
            paddingX="sm"
            paddingY="xs"
            cursor="pointer"
            background={selected ? "bg.active" : "transparent"}
            _hover={{ background: selected ? "bg.active" : "bg.hover" }}
            onMouseEnter={() => onHighlight(index)}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => onSelect(option, index)}
          >
            <Icon as={option.iconComponent} boxSize="16px" flexShrink={0} />
            <Text minWidth="0" truncate textStyle="label/M/medium">
              {option.label}
            </Text>
          </Flex>
        );
      })}
    </Box>
  );
};

export const MarkdownSlashCommandPlugin = () => {
  const imageFiles = useContext(MarkdownImageFilesContext);
  const imagePicker = useMarkdownImagePicker(imageFiles);
  const [query, setQuery] = useState<string | null>(null);
  const [imageParagraphKey, setImageParagraphKey] = useState<string>();
  const options = commandDefinitions
    .filter((option) => !query || option.label.toLowerCase().includes(query.toLowerCase()))
    .map((option) => ({ ...option, key: option.id, setRefElement: () => {} }));

  return (
    <>
      <LexicalTypeaheadMenuPlugin<SlashCommandOption>
        onQueryChange={setQuery}
        triggerFn={slashTrigger}
        options={options}
        onSelectOption={(option, queryNode, closeMenu) => {
          if (option.id === "image") {
            const paragraph = queryNode?.getParent();
            if (!queryNode || !$isParagraphNode(paragraph)) return;
            $addUpdateTag(HISTORY_MERGE_TAG);
            queryNode.remove();
            paragraph.selectStart();
            closeMenu();
            if (imageFiles) imagePicker.open();
            else setImageParagraphKey(paragraph.getKey());
            return;
          }

          $addUpdateTag(HISTORY_MERGE_TAG);
          $replaceSlashWithBlock(queryNode, option.id);
          closeMenu();
        }}
        menuRenderFn={(anchorElementRef, menu) => {
          if (!anchorElementRef.current) return null;
          return ReactDOM.createPortal(
            <SlashCommandMenu
              anchor={anchorElementRef}
              options={menu.options}
              selectedIndex={menu.selectedIndex}
              onHighlight={menu.setHighlightedIndex}
              onSelect={(option, index) => {
                menu.setHighlightedIndex(index);
                menu.selectOptionAndCleanUp(option);
              }}
            />,
            anchorElementRef.current,
          );
        }}
      />
      {imagePicker.controls}
      {imageParagraphKey ? (
        <MarkdownImageUrlDialog paragraphKey={imageParagraphKey} onClose={() => setImageParagraphKey(undefined)} />
      ) : null}
    </>
  );
};
