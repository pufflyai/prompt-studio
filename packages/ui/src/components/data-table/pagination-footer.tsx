import { Button } from "@ui-sdk/react/button";
import {
  NumberInput,
  NumberInputControl,
  NumberInputDecrement,
  NumberInputIncrement,
} from "@ui-sdk/react/number-input";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, ChevronUp } from "lucide-react";
import { ResourceActionMenu } from "../overlays/resource-action-menu";

interface PaginationFooterProps {
  pageCount: number;
  navigationIndex?: number;
  loading?: boolean;
  pageIndex: number;
  pageSize: number;
  pageSizeOptions: number[];
  onPageChange: (pageIndex: number) => void;
  onPageSizeChange: (pageSize: number) => void;
}

export function PaginationFooter(props: PaginationFooterProps) {
  const { pageCount, pageIndex, pageSize, pageSizeOptions, onPageChange, onPageSizeChange } = props;
  const totalPages = Math.max(pageCount, 1);
  const navigationIndex = props.navigationIndex ?? pageIndex;
  const canGoBack = navigationIndex > 0;
  const canGoForward = navigationIndex < totalPages - 1;

  return (
    <div className="pstdio-data-table-pagination">
      {props.loading ? (
        <span role="status" aria-live="polite">
          Loading page {navigationIndex + 1}
        </span>
      ) : null}
      <div className="pstdio-data-table-page-size">
        <span>Rows per page</span>
        <ResourceActionMenu
          contentLabel="Rows per page"
          contentMinWidth="8rem"
          positioning={{ placement: "top-start" }}
          actions={pageSizeOptions.map((option) => ({
            key: String(option),
            label: String(option),
            isSelected: option === pageSize,
            onSelect: () => onPageSizeChange(option),
          }))}
        >
          <Button data-size="xs" data-variant="outline">
            {pageSize}
          </Button>
        </ResourceActionMenu>
      </div>
      <fieldset className="pstdio-data-table-page-actions" aria-label="Page navigation">
        <Button data-size="xs" aria-label="Go to first page" onClick={() => onPageChange(0)} disabled={!canGoBack}>
          <ChevronsLeft size={14} aria-hidden />
        </Button>
        <Button
          data-size="xs"
          aria-label="Go to previous page"
          onClick={() => onPageChange(navigationIndex - 1)}
          disabled={!canGoBack}
        >
          <ChevronLeft size={14} aria-hidden />
        </Button>
        <Button
          data-size="xs"
          aria-label="Go to next page"
          onClick={() => onPageChange(navigationIndex + 1)}
          disabled={!canGoForward}
        >
          <ChevronRight size={14} aria-hidden />
        </Button>
        <Button
          data-size="xs"
          aria-label="Go to last page"
          onClick={() => onPageChange(totalPages - 1)}
          disabled={!canGoForward}
        >
          <ChevronsRight size={14} aria-hidden />
        </Button>
      </fieldset>
      <div className="pstdio-data-table-page-number">
        <span>Page</span>
        <NumberInput
          className="pstdio-data-table-page-input"
          data-size="xs"
          min={1}
          max={totalPages}
          value={pageIndex + 1}
          onValueChange={(value) => onPageChange(Math.min(totalPages, Math.max(1, Math.trunc(value ?? 1))) - 1)}
        >
          <NumberInputControl
            role="spinbutton"
            aria-label="Page number"
            aria-valuemin={1}
            aria-valuemax={totalPages}
            aria-valuenow={pageIndex + 1}
            className="nodrag"
          />
          <div className="pstdio-data-table-page-stepper">
            <NumberInputIncrement aria-label="Next page">
              <ChevronUp size={12} aria-hidden />
            </NumberInputIncrement>
            <NumberInputDecrement aria-label="Previous page">
              <ChevronDown size={12} aria-hidden />
            </NumberInputDecrement>
          </div>
        </NumberInput>
        <span>of {totalPages}</span>
      </div>
    </div>
  );
}
