import { Button } from "@ui-sdk/react/button";
import { ListFilter } from "lucide-react";
import type { Ref } from "react";
import { Tooltip } from "@/components/primitives/tooltip";
import "./collection-view-bar.css";

interface CollectionFilterButtonProps {
  count: number;
  buttonRef: Ref<HTMLButtonElement>;
  open: boolean;
  onClick(): void;
}

export const CollectionFilterButton = ({ count, buttonRef, open, onClick }: CollectionFilterButtonProps) => (
  <Tooltip content="Filter">
    <Button
      ref={buttonRef}
      aria-label="Filter"
      aria-haspopup="dialog"
      aria-expanded={open}
      data-variant={count > 0 ? "subtle" : "ghost"}
      data-size="2xs"
      onClick={onClick}
    >
      <ListFilter size={16} aria-hidden />
      {count > 0 && <span className="pstdio-view-bar-count">{count}</span>}
    </Button>
  </Tooltip>
);
