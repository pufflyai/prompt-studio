import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import "./item-section.css";

export interface ItemSectionProps {
  children: ReactNode;
  title?: string;
  defaultOpen?: boolean;
  action?: ReactNode;
}

/** A collapsible section wrapper with a title trigger and optional action. */
export const ItemSection = (props: ItemSectionProps) => {
  const { children, title, defaultOpen = true, action } = props;
  return (
    <Collapsible defaultOpen={defaultOpen} className="pstdio-item-section">
      <div className="pstdio-item-section-header">
        <CollapsibleTrigger className="pstdio-item-section-trigger" aria-label={title ? undefined : "Toggle section"}>
          {title ? <span>{title}</span> : null}
          <ChevronRight size={16} aria-hidden="true" />
        </CollapsibleTrigger>
        {action ? <div className="pstdio-item-section-action">{action}</div> : null}
      </div>
      <CollapsiblePanel>{children}</CollapsiblePanel>
    </Collapsible>
  );
};
