import { Button } from "@ui-sdk/react/button";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { Braces, ChevronRight } from "lucide-react";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { useScopedPopover } from "@/utils/use-scoped-popover";
import { HighlightedText } from "../collection-view/highlighted-text";
import {
  buildJsonFields,
  FriendlyJsonDisplay,
  getJsonCellSummary,
  isJsonImageArray,
  isJsonImageValue,
} from "./friendly-json-display";

interface JsonCellProps {
  columnLabel: string;
  value: unknown;
  search?: string;
}

const stopRowActivation = (event: { stopPropagation: () => void }) => event.stopPropagation();

export const JsonCell = (props: JsonCellProps) => {
  const { columnLabel, value, search = "" } = props;
  const { popover, contentRef } = useScopedPopover();
  const fields = buildJsonFields(value);
  const imageFields = fields
    .flatMap((field) => {
      if (isJsonImageValue(field.value, field.label)) return [field];
      if (!Array.isArray(field.value) || !isJsonImageArray(field.value, field.label)) return [];
      return field.value.map((image, index) => ({ label: `${field.label} ${index + 1}`, value: image }));
    })
    .slice(0, 2);
  const summary = getJsonCellSummary(value);

  return (
    <Popover {...popover}>
      <PopoverTrigger
        aria-label={`View ${columnLabel} details`}
        className="pstdio-table-json-trigger"
        render={<Button data-size="xs" data-variant="ghost" />}
        onClick={stopRowActivation}
      >
        {imageFields.length > 0 ? (
          <span className="pstdio-table-json-images">
            {imageFields.map((field) => (
              <img key={field.label} src={String(field.value)} alt={`${field.label} preview`} width={22} height={22} />
            ))}
          </span>
        ) : (
          <Braces size={14} aria-hidden />
        )}
        <span className="pstdio-table-json-summary">
          <HighlightedText text={summary} query={search} />
        </span>
        <ChevronRight size={12} aria-hidden />
      </PopoverTrigger>
      <PopoverContent
        ref={contentRef}
        aria-label={`${columnLabel} details`}
        align="start"
        sideOffset={6}
        className="pstdio-table-json-popover"
        onClick={stopRowActivation}
      >
        <ScrollArea viewportProps={{ style: { overscrollBehavior: "contain" } }} style={{ maxHeight: "22.5rem" }}>
          <FriendlyJsonDisplay value={value} />
        </ScrollArea>
      </PopoverContent>
    </Popover>
  );
};
