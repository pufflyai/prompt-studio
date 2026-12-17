import { Box, chakra } from "@chakra-ui/react";
import { ContentEditable as LexicalContentEditable } from "@lexical/react/LexicalContentEditable";
import { ScrollArea } from "@/components/primitives/scroll-area";

const StyledEditable = chakra(LexicalContentEditable);

interface ContentEditableProps {
  ariaLabel?: string;
  tabIndex?: number;
  onRef?: (elem: HTMLDivElement) => void;
  fullWidth?: boolean;
  padding?: string;
  layerStyle?: "markdownEditorInset";
  isRichMessage?: boolean;
  scrollable?: boolean;
}

export function ContentEditable({
  ariaLabel,
  tabIndex,
  onRef,
  fullWidth = false,
  padding,
  layerStyle,
  isRichMessage = false,
  scrollable = true,
}: ContentEditableProps) {
  const editor = (
    <Box ref={onRef} width="100%" minH="100%" layerStyle={layerStyle} padding={padding}>
      <StyledEditable
        aria-label={ariaLabel}
        tabIndex={tabIndex}
        data-testid="content-editable"
        height="fit-content"
        minH="100%"
        width="100%"
        maxWidth={fullWidth ? "100%" : "document-content"}
        marginInline={fullWidth ? "0" : "auto"}
        textStyle="paragraph/M/regular"
        fontFamily="document"
        lineHeight="var(--chakra-pstdio-document-line-height, 171%)"
        fontSize="calc(var(--chakra-pstdio-document-font-size, var(--chakra-font-sizes-md)) * var(--rich-text-font-scale, 1))"
        position="relative"
        outline="none"
      />
    </Box>
  );

  if (!scrollable) return editor;

  return (
    <ScrollArea
      className="rich-text"
      data-rich-message={isRichMessage ? "true" : undefined}
      height="100%"
      minH="0"
      position="relative"
      contentProps={{ width: "100%", minH: "100%" }}
    >
      {editor}
    </ScrollArea>
  );
}
