import { Box, type ScrollArea as ChakraScrollArea } from "@chakra-ui/react";
import * as React from "react";

type VerticalScrollbarProps = Omit<ChakraScrollArea.ScrollbarProps, "orientation">;
type HorizontalScrollbarProps = Omit<ChakraScrollArea.ScrollbarProps, "orientation">;

export interface ScrollAreaProps extends ChakraScrollArea.RootProps {
  viewportRef?: React.Ref<HTMLDivElement>;
  contentRef?: React.Ref<HTMLDivElement>;
  viewportProps?: ChakraScrollArea.ViewportProps;
  contentProps?: ChakraScrollArea.ContentProps;
  verticalScrollbarProps?: VerticalScrollbarProps;
  horizontalScrollbarProps?: HorizontalScrollbarProps;
  showVerticalScrollbar?: boolean;
  showHorizontalScrollbar?: boolean;
  showCorner?: boolean;
}

export const ScrollArea = React.forwardRef<HTMLDivElement, ScrollAreaProps>(function ScrollArea(props, ref) {
  const {
    children,
    viewportRef,
    contentRef,
    viewportProps,
    contentProps,
    verticalScrollbarProps,
    horizontalScrollbarProps,
    showVerticalScrollbar = true,
    showHorizontalScrollbar = false,
    showCorner = showVerticalScrollbar && showHorizontalScrollbar,
    size = "xs",
    ...rest
  } = props;

  const mergedContentProps = showHorizontalScrollbar
    ? contentProps
    : { ...contentProps, style: { minWidth: 0, ...contentProps?.style } };

  // Diagnostic only. Compare native browser scrolling to mounted scrollbar controllers.
  return (
    <Box
      ref={ref}
      data-scope="scroll-area"
      data-part="root"
      display="flex"
      flexDirection="column"
      width="full"
      height="full"
      position="relative"
      overflow="hidden"
      {...rest}
    >
      <Box
        data-scope="scroll-area"
        data-part="viewport"
        display="flex"
        flexDirection="column"
        height="full"
        width="full"
        outline="none"
        tabIndex={0}
        overflowX={showHorizontalScrollbar ? "auto" : "hidden"}
        overflowY={showVerticalScrollbar ? "auto" : "hidden"}
        {...viewportProps}
        ref={viewportRef}
      >
        <Box data-scope="scroll-area" data-part="content" minWidth="100%" {...mergedContentProps} ref={contentRef}>
          {children}
        </Box>
      </Box>
    </Box>
  );
});
