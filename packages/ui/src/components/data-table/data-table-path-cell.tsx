import { Tooltip } from "@/components/primitives/tooltip";
import { HighlightedText } from "../collection-view/highlighted-text";

// Long paths keep their start and final characters, so the folder name stays readable (documentation/guidance/0002-design.md).
const visibleEndLength = 5;

export const DataTablePathCell = (props: { value: string; search?: string }) => {
  const { value, search = "" } = props;
  const start = value.slice(0, -visibleEndLength);
  const end = value.slice(-visibleEndLength);

  return (
    <Tooltip content={value}>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard focus reveals the complete path. */}
      <span className="pstdio-table-path" tabIndex={0}>
        <span className="pstdio-table-path-prefix">
          <HighlightedText text={start} query={search} />
        </span>
        <span className="pstdio-table-path-suffix">
          <HighlightedText text={end} query={search} />
        </span>
      </span>
    </Tooltip>
  );
};
