import { Box, chakra, Text } from "@chakra-ui/react";
import type { PlannedTarget } from "../data";
import { compassLabels, figureLabels } from "./labels";

const placed = { position: "absolute", top: "0", left: "0", visibility: "hidden", willChange: "transform" } as const;

interface SkyLabelsProps {
  targets: PlannedTarget[];
  selectedId: string;
  onSelect(target: PlannedTarget): void;
}

/** Everything in the sky that has a name. The scene moves these elements; React only draws them. */
export const SkyLabels = ({ targets, selectedId, onSelect }: SkyLabelsProps) => (
  <>
    {figureLabels.map(({ name }) => (
      <Text
        key={name}
        data-sky={`figure:${name}`}
        {...placed}
        color="blue.fg"
        opacity="0.55"
        fontSize="2xs"
        letterSpacing="0.14em"
        textTransform="uppercase"
        whiteSpace="nowrap"
      >
        {name}
      </Text>
    ))}
    {compassLabels.map(({ name }) => (
      <Text
        key={name}
        data-sky={`compass:${name}`}
        {...placed}
        color="fg"
        opacity={name.length === 1 ? 0.8 : 0.4}
        fontSize={name.length === 1 ? "md" : "xs"}
        fontWeight="medium"
      >
        {name}
      </Text>
    ))}
    {targets.map((target) => {
      const selected = target.id === selectedId;
      return (
        <chakra.button
          key={target.id}
          type="button"
          data-sky={`target:${target.id}`}
          {...placed}
          boxSize="16"
          pointerEvents="auto"
          cursor="pointer"
          aria-pressed={selected}
          aria-label={target.name}
          className="group"
          onClick={() => onSelect(target)}
        >
          <Box
            position="absolute"
            inset={selected ? "0" : "2"}
            rounded="full"
            borderWidth="1px"
            borderStyle={selected ? "solid" : "dashed"}
            borderColor={selected ? "blue.fg" : "transparent"}
            boxShadow={selected ? "0 0 24px -6px currentColor" : undefined}
            color="blue.fg"
            transition="all 200ms"
            _groupHover={{ borderColor: "blue.fg" }}
          />
          <Text
            position="absolute"
            // Two of Orion's nebulas are neighbours, so one of them has its name above.
            {...(target.id === "b33" ? { bottom: "100%" } : { top: "100%" })}
            left="50%"
            transform="translateX(-50%)"
            whiteSpace="nowrap"
            fontSize="xs"
            fontWeight={selected ? "semibold" : "normal"}
            color={selected ? "fg" : "fg.muted"}
            textShadow="0 1px 6px black"
            _groupHover={{ color: "fg" }}
          >
            {target.name}
          </Text>
        </chakra.button>
      );
    })}
  </>
);
