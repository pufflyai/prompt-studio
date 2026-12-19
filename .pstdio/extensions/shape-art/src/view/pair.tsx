import { Box, Button, Flex, Input, Text } from "@chakra-ui/react";
import { useState } from "react";
import { backgroundPresets } from "../art/recipe";
import type { StudioDraft } from "../studio-state";
import { ArtCanvas } from "./art-canvas";
import { title } from "./recipe-controls";

interface PairProps {
  draft: StudioDraft;
  busy: boolean;
  onClose: () => void;
  onExport: (id: string) => void;
}

export const Pair = ({ draft, busy, onClose, onExport }: PairProps) => {
  const { recipe } = draft;
  const [name, setName] = useState(`${draft.id}-pair`);
  return (
    <Flex direction="column" minH="0" flex="1" overflowY="auto">
      <Flex flex="1" wrap="wrap" alignContent="center" gap="md" p="md">
        {(["ink", "paper"] as const).map((key) => (
          <Flex
            key={key}
            direction="column"
            justify="center"
            gap="sm"
            minW="0"
            flex={recipe.width / recipe.height > 2 ? "1 1 100%" : "1 1 17rem"}
          >
            <Box w="full" aspectRatio={recipe.width / recipe.height} maxH="55vh">
              <ArtCanvas label={title(key)} recipe={{ ...recipe, ...backgroundPresets[key] }} />
            </Box>
            <Text textAlign="center" textStyle="label/S/medium" overflowWrap="anywhere">
              {title(key)} · {name}
              {key === "paper" ? "-light" : ""}
            </Text>
          </Flex>
        ))}
      </Flex>
      <Flex flexShrink="0" wrap="wrap" align="center" gap="sm" p="sm" bg="bg" borderTopWidth="1px">
        <Input
          aria-label="Pair file name"
          size="sm"
          flex="1"
          minW="8rem"
          value={name}
          onChange={(e) => setName(e.target.value)}
          disabled={busy}
        />
        <Button size="sm" variant="ghost" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button size="sm" onClick={() => onExport(name)} disabled={busy || !name}>
          Save pair
        </Button>
      </Flex>
    </Flex>
  );
};
