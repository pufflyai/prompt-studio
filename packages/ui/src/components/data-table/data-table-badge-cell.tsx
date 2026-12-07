import { Badge } from "@pstdio/ui-core/components";
import { semanticUiColor } from "@/utils/semantic-ui-color";
import { HighlightedText } from "../collection-view/highlighted-text";
import type { DataTableBadgeCategory } from "./types";

interface DataTableBadgeCellProps {
  value: string | number | boolean;
  search?: string;
  categories?: DataTableBadgeCategory[];
}

export const DataTableBadgeCell = (props: DataTableBadgeCellProps) => {
  const { value, categories, search = "" } = props;
  const palette = categories?.find((category) => category.value === value)?.palette ?? "gray";

  return (
    <Badge className="pstdio-table-category-badge" style={{ color: semanticUiColor(`${palette}.500`) }}>
      <HighlightedText text={String(value)} query={search} />
    </Badge>
  );
};
