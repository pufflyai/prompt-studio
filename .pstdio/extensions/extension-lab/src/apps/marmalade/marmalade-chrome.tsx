import { HStack, Text } from "@chakra-ui/react";
import { useMarmalade } from "./marmalade-store";

export const MarmaladeStatus = () => {
  const width = useMarmalade((projection) => projection.state.document.width);
  const height = useMarmalade((projection) => projection.state.document.height);
  const layers = useMarmalade((projection) => projection.state.document.layers.length);
  const selected = useMarmalade((projection) => projection.state.selectedIds.length);
  return (
    <HStack h="full" px="sm" gap="md" fontSize="xs" aria-label="Marmalade status">
      <Text>
        {width} × {height} px
      </Text>
      <Text ms="auto">
        {layers === 1 ? "1 layer" : `${layers} layers`}
        {selected > 1 ? ` · ${selected} selected` : ""}
      </Text>
    </HStack>
  );
};
