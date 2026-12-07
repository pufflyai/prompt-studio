import {
  ScrollAreaContent,
  ScrollAreaCorner,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
  ScrollArea as SdkScrollArea,
} from "@ui-sdk/react/scroll-area";
import type { ComponentProps } from "react";
import "./scroll-area.css";

type ScrollbarProps = Omit<ComponentProps<typeof ScrollAreaScrollbar>, "orientation" | "children">;

export interface ScrollAreaProps extends Omit<ComponentProps<typeof SdkScrollArea>, "className" | "children"> {
  children?: React.ReactNode;
  className?: string;
  viewportRef?: React.Ref<HTMLDivElement>;
  contentRef?: React.Ref<HTMLDivElement>;
  viewportProps?: Omit<ComponentProps<typeof ScrollAreaViewport>, "children">;
  contentProps?: Omit<ComponentProps<typeof ScrollAreaContent>, "children">;
  verticalScrollbarProps?: ScrollbarProps;
  horizontalScrollbarProps?: ScrollbarProps;
  showVerticalScrollbar?: boolean;
  showHorizontalScrollbar?: boolean;
  showCorner?: boolean;
  size?: "xs" | "sm" | "md" | "lg";
}

export const ScrollArea = (props: ScrollAreaProps) => {
  const {
    children,
    className,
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

  return (
    <SdkScrollArea {...rest} className={["pstdio-scroll-area", className].filter(Boolean).join(" ")} data-size={size}>
      <ScrollAreaViewport {...viewportProps} ref={viewportRef ?? viewportProps?.ref}>
        <ScrollAreaContent {...contentProps} ref={contentRef ?? contentProps?.ref}>
          {children}
        </ScrollAreaContent>
      </ScrollAreaViewport>
      {showVerticalScrollbar ? (
        <ScrollAreaScrollbar {...verticalScrollbarProps} orientation="vertical">
          <ScrollAreaThumb />
        </ScrollAreaScrollbar>
      ) : null}
      {showHorizontalScrollbar ? (
        <ScrollAreaScrollbar {...horizontalScrollbarProps} orientation="horizontal">
          <ScrollAreaThumb />
        </ScrollAreaScrollbar>
      ) : null}
      {showCorner ? <ScrollAreaCorner /> : null}
    </SdkScrollArea>
  );
};
