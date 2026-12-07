import { Button, Icon as ChakraIcon, IconButton, Spinner, Stack, Text } from "@chakra-ui/react";
import { Check, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import { NumberInputField, NumberInputRoot } from "@/components/primitives/number-input";
import { ScopedMenu as Menu } from "@/utils/scoped-overlays";
import { Portal } from "@/utils/ui-scope";
import { ListRow } from "../list-row/list-row";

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
    <div
      className="pstdio-flex"
      style={{
        flexShrink: "0",
        alignItems: "center",
        justifyContent: "flex-end",
        borderTop: "1px solid",
        borderColor: "var(--pstdio-border-subtle)",
        paddingInline: "var(--pstdio-space-md)",
      }}
    >
      <div
        className="pstdio-stack"
        style={{
          alignItems: "center",
          flexDirection: "row",
          justifyContent: "flex-end",
          paddingBlock: "var(--pstdio-space-md)",
        }}
      >
        {props.loading ? (
          <Stack role="status" aria-live="polite" direction="row" alignItems="center" gap="xs">
            <Spinner size="xs" />
            <Text textStyle="label/S/regular">Loading page {navigationIndex + 1}</Text>
          </Stack>
        ) : null}
        <div
          className="pstdio-flex"
          style={{ alignItems: "center", gap: "var(--pstdio-space-md)", marginRight: "var(--pstdio-space-lg)" }}
        >
          <Text textStyle="label/S/regular">Rows per page</Text>
          <Menu.Root>
            <Menu.Trigger asChild>
              <Button size="xs" variant="outline">
                {pageSize}
              </Button>
            </Menu.Trigger>
            <Portal>
              <Menu.Positioner>
                <Menu.Content bg="bg">
                  {pageSizeOptions.map((option) => (
                    <Menu.Item key={option} value={`${option}`} asChild>
                      <ListRow
                        asChild
                        variant="full-width"
                        label={`${option}`}
                        isSelected={option === pageSize}
                        endContent={option === pageSize ? <ChakraIcon as={Check} boxSize="3.5" /> : undefined}
                        onActivate={() => onPageSizeChange(option)}
                      />
                    </Menu.Item>
                  ))}
                </Menu.Content>
              </Menu.Positioner>
            </Portal>
          </Menu.Root>
        </div>
        <IconButton size="xs" aria-label="Go to first page" onClick={() => onPageChange(0)} disabled={!canGoBack}>
          <ChakraIcon as={ChevronsLeft} boxSize="14px" />
        </IconButton>
        <IconButton
          size="xs"
          aria-label="Go to previous page"
          onClick={() => onPageChange(navigationIndex - 1)}
          disabled={!canGoBack}
        >
          <ChakraIcon as={ChevronLeft} boxSize="14px" />
        </IconButton>
        <IconButton
          size="xs"
          aria-label="Go to next page"
          onClick={() => onPageChange(navigationIndex + 1)}
          disabled={!canGoForward}
        >
          <ChakraIcon as={ChevronRight} boxSize="14px" />
        </IconButton>
        <IconButton
          size="xs"
          aria-label="Go to last page"
          onClick={() => onPageChange(totalPages - 1)}
          disabled={!canGoForward}
        >
          <ChakraIcon as={ChevronsRight} boxSize="14px" />
        </IconButton>
        <div
          className="pstdio-flex"
          style={{
            alignItems: "center",
            height: "100%",
            marginLeft: "var(--pstdio-space-lg)",
            marginRight: "var(--pstdio-space-xl)",
            gap: "var(--pstdio-space-md)",
          }}
        >
          <p>Page</p>
          <NumberInputRoot
            margin="2xs"
            width="3rem"
            size="xs"
            min={1}
            max={totalPages}
            value={`${pageIndex + 1}`}
            onValueChange={(details) => {
              const next = Number.isNaN(details.valueAsNumber) ? 1 : details.valueAsNumber;
              const clamped = Math.min(totalPages, Math.max(1, next));
              onPageChange(clamped - 1);
            }}
          >
            <NumberInputField className="nodrag" />
          </NumberInputRoot>
          <p>of {totalPages}</p>
        </div>
      </div>
    </div>
  );
}
