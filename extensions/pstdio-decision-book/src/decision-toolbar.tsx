import { HStack, IconButton, Input, InputGroup } from "@chakra-ui/react";
import { Tooltip } from "@pstdio/ui";
import { CollectionFilter, type CollectionFilterProps } from "@pstdio/ui/collection-view";
import { Search, X } from "lucide-react";
import { type ReactNode, useState } from "react";

interface Props extends CollectionFilterProps {
  display?: ReactNode;
  query: string;
  search: (value: string) => void;
}
function SearchControl({ query, search }: Pick<Props, "query" | "search">) {
  const [active, show] = useState(false);
  const close = () => {
    search("");
    show(false);
  };
  if (!active)
    return (
      <Tooltip content="Search">
        <IconButton variant="ghost" size="2xs" aria-label="Search this view" onClick={() => show(true)}>
          <Search />
        </IconButton>
      </Tooltip>
    );
  return (
    <InputGroup
      maxW="56"
      minW="0"
      startElement={<Search size={14} />}
      endElement={
        <IconButton size="2xs" aria-label="Close search" variant="ghost" onClick={close}>
          <X />
        </IconButton>
      }
    >
      <Input
        size="xs"
        autoFocus
        aria-label="Search this view"
        placeholder="Search…"
        value={query}
        onChange={(event) => search(event.target.value)}
        onBlur={() => {
          if (!query) show(false);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") close();
        }}
      />
    </InputGroup>
  );
}
export function DecisionToolbar({ display, query, search, ...filter }: Props) {
  return (
    <HStack px="md" justify="end" gap="xs" minH="9" flexWrap="wrap" borderBottomWidth="1px" borderColor="border.subtle">
      <SearchControl query={query} search={search} />
      <CollectionFilter {...filter} />
      {display}
    </HStack>
  );
}
