import { Box, Button, Flex, Grid, Text } from "@chakra-ui/react";
import { useState } from "react";
import { paletteNames, pigmentColors } from "../art/palettes";
import { layouts, type Recipe } from "../art/recipe";
import { ArtCanvas } from "./art-canvas";
import { title } from "./recipe-controls";

const modes = { layout: "Layouts", palette: "Palettes", seed: "Variations" };
type Mode = keyof typeof modes;
const choices = (mode: Mode, batch: string) => {
  if (mode === "layout") return layouts;
  if (mode === "palette") return paletteNames;
  return Array.from({ length: 6 }, (_, index) => `${batch}-${index + 1}`);
};
export const newSeed = () => crypto.randomUUID().slice(0, 8);

interface ExploreProps {
  recipe: Recipe;
  busy: boolean;
  onChoose: (id: Mode, value: string) => void;
  onClose: () => void;
}

export const Explore = ({ recipe, busy, onChoose, onClose }: ExploreProps) => {
  const [mode, setMode] = useState<Mode>("layout");
  const [batch, setBatch] = useState(newSeed);
  return (
    <Flex direction="column" minH="0" flex="1">
      <Flex gap="xs" align="center" px="sm" py="xs" wrap="wrap" borderBottomWidth="1px" bg="bg">
        {(Object.keys(modes) as Mode[]).map((id) => (
          <Button
            size="xs"
            disabled={busy}
            variant={mode === id ? "solid" : "ghost"}
            key={id}
            aria-pressed={mode === id}
            onClick={() => setMode(id)}
          >
            {modes[id]}
          </Button>
        ))}
        {mode === "seed" && (
          <Button size="xs" variant="outline" onClick={() => setBatch(newSeed())}>
            Shuffle
          </Button>
        )}
        <Button size="xs" disabled={busy} variant="ghost" ms="auto" onClick={onClose}>
          Cancel
        </Button>
      </Flex>
      <Box overflowY="auto" flex="1" minH="0" p="md" key={mode}>
        <Grid templateColumns="repeat(auto-fit,minmax(min(100%, 14rem),1fr))" gap="md" maxW="70rem" mx="auto">
          {choices(mode, batch).map((value, i) => {
            const option = { ...recipe, [mode]: value };
            const selected = recipe[mode] === value;
            const label = mode === "seed" ? `Variation ${i + 1}` : title(value);
            return (
              <Button
                key={value}
                aria-label={label}
                aria-pressed={selected}
                variant="outline"
                disabled={busy}
                onClick={() => onChoose(mode, value)}
                flexDirection="column"
                p="xs"
                gap="xs"
                h="auto"
                bg="bg"
                borderColor={selected ? "fg" : "border"}
                minW="0"
                overflow="hidden"
                borderRadius="lg"
              >
                <Box
                  w="full"
                  aspectRatio={Math.min(3, Math.max(1, recipe.width / recipe.height))}
                  overflow="hidden"
                  borderRadius="md"
                  bg="bg.subtle"
                >
                  <ArtCanvas recipe={option} label={label} thumbnail />
                </Box>
                <Flex w="full" align="center" gap="sm" px="xs" py="2xs">
                  <Text textStyle="label/S/medium">{label}</Text>
                  {mode === "palette" && (
                    <Flex gap="2xs" aria-hidden="true">
                      {Object.entries(pigmentColors(option)).map(([kind, color]) => (
                        <Box key={kind} w="2.5" h="2.5" rounded="full" bg={color} />
                      ))}
                    </Flex>
                  )}
                  {selected && (
                    <Text ms="auto" textStyle="label/XS/regular" color="fg.muted">
                      Current
                    </Text>
                  )}
                </Flex>
              </Button>
            );
          })}
        </Grid>
      </Box>
    </Flex>
  );
};
