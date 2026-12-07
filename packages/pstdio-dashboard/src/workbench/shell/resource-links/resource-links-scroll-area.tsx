import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import type { AriaAttributes, ReactNode } from "react";
import "./resource-links-scroll-area.css";

interface ResourceLinksScrollAreaProps {
  children: ReactNode;
  maxHeight: string;
  "aria-label"?: AriaAttributes["aria-label"];
}

export const ResourceLinksScrollArea = (props: ResourceLinksScrollAreaProps) => {
  const { children, maxHeight, "aria-label": label } = props;
  return (
    <ScrollArea className="resource-links-scroll-area" style={{ maxHeight }} aria-label={label}>
      <ScrollAreaViewport>
        <ScrollAreaContent>{children}</ScrollAreaContent>
      </ScrollAreaViewport>
      <ScrollAreaScrollbar orientation="vertical">
        <ScrollAreaThumb />
      </ScrollAreaScrollbar>
    </ScrollArea>
  );
};
