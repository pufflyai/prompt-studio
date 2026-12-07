import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import type { ReactNode } from "react";

interface RegionScrollAreaProps {
  children: ReactNode;
  horizontal?: boolean;
  hidden?: boolean;
}

export const RegionScrollArea = (props: RegionScrollAreaProps) => {
  const { children, horizontal = false, hidden = false } = props;
  const axis = horizontal ? "horizontal" : "vertical";
  return (
    <ScrollArea data-workbench-region-scroll={axis} hidden={hidden}>
      <ScrollAreaViewport>
        <ScrollAreaContent>{children}</ScrollAreaContent>
      </ScrollAreaViewport>
      <ScrollAreaScrollbar orientation={axis}>
        <ScrollAreaThumb />
      </ScrollAreaScrollbar>
    </ScrollArea>
  );
};
