import { Button } from "@ui-sdk/react/button";
import { ListFilter } from "lucide-react";
import { EmptyState } from "@/components/primitives/empty-state";

interface CollectionFilterEmptyStateProps {
  ruleCount: number;
  hiddenCount: number;
  onEditFilter?: () => void;
}

/** Filter feedback leaves room for the collection's group structure below. */
export const CollectionFilterEmptyState = (props: CollectionFilterEmptyStateProps) => {
  const { ruleCount, hiddenCount, onEditFilter } = props;
  return (
    <EmptyState
      role="status"
      size="sm"
      style={{ flexShrink: 0 }}
      icon={<ListFilter aria-hidden />}
      title="Nothing matches this view"
      description={`${ruleCount} filter ${ruleCount === 1 ? "rule hides" : "rules hide"} all ${hiddenCount} ${hiddenCount === 1 ? "item" : "items"}.`}
    >
      {onEditFilter ? (
        <Button data-size="xs" data-variant="outline" onClick={onEditFilter}>
          <ListFilter /> Edit filter
        </Button>
      ) : null}
    </EmptyState>
  );
};
