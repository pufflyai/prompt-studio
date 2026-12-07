import { Text } from "@chakra-ui/react";
import type { ViewSort } from "@pstdio/sdk/extensions";
import type { AttributeDescriptor } from "../kanban-renderer/types";
import { fieldIcon } from "./collection-view-field-icon";
import { canSortField, findField } from "./collection-view-fields";
import { sortDirectionLabel } from "./collection-view-labels";
import { RuleSelect } from "./rule-select";

export interface DisplaySortControlProps {
  fields: AttributeDescriptor[];
  sorts: ViewSort[];
  onSortsChange: (sorts: ViewSort[]) => void;
}

/** Display settings and table headers edit the same single sort. */
export const DisplaySortControl = (props: DisplaySortControlProps) => {
  const { fields, sorts, onSortsChange } = props;
  const sort = sorts[0];
  const field = sort ? findField(fields, sort.attributeId) : undefined;
  return (
    <div className="pstdio-stack" data-testid="display-sort-control" style={{ gap: "1px" }}>
      <div
        className="pstdio-row"
        style={{
          paddingInline: "var(--pstdio-space-md)",
          minHeight: "calc(var(--ui-spacing) * 7)",
          gap: "var(--pstdio-space-md)",
        }}
      >
        <Text textStyle="label/S/regular" flex="1">
          Ordering
        </Text>
        <RuleSelect
          aria-label="Ordering"
          width="9rem"
          value={sort ? `field:${sort.attributeId}` : "none"}
          options={[
            { value: "none", label: "None" },
            ...fields
              .filter(canSortField)
              .map((entry) => ({ value: `field:${entry.id}`, label: entry.label, icon: fieldIcon(entry) })),
          ]}
          onSelect={(choice) =>
            onSortsChange(
              choice === "none" ? [] : [{ attributeId: choice.slice(6), direction: sort?.direction ?? "asc" }],
            )
          }
        />
      </div>
      {sort ? (
        <div
          className="pstdio-row"
          style={{
            paddingInline: "var(--pstdio-space-md)",
            minHeight: "calc(var(--ui-spacing) * 7)",
            gap: "var(--pstdio-space-md)",
          }}
        >
          <Text textStyle="label/S/regular" flex="1">
            Direction
          </Text>
          <RuleSelect
            aria-label="Sort direction"
            width="9rem"
            value={sort.direction}
            options={[
              { value: "asc", label: sortDirectionLabel(field, "asc") },
              { value: "desc", label: sortDirectionLabel(field, "desc") },
            ]}
            onSelect={(direction) => {
              // Choosing the checked direction again keeps the sort; only Ordering clears it.
              if (direction !== sort.direction) {
                onSortsChange([{ ...sort, direction: direction as ViewSort["direction"] }]);
              }
            }}
          />
        </div>
      ) : null}
    </div>
  );
};
