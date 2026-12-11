import {
  Button,
  Field,
  Group,
  HStack,
  IconButton,
  Input,
  NumberInput,
  Separator,
  SimpleGrid,
  Stack,
  Text,
} from "@chakra-ui/react";
import { ScrollArea } from "@pstdio/ui";
import { useState } from "react";
import { useExampleStore } from "../example-store";
import { ExampleIcon } from "../icon";
import { type ExampleViewInput, usePageSelection } from "../view-context";
import { type KilnVector, kilnObjects } from "./kiln-data";
import { kilnPositionAt } from "./kiln-position";
import { keyKilnPosition, kilnObjectState, kilnStore, setKilnColor } from "./kiln-state";
import { RowButton } from "./row-button";

const Micro = (props: { children: string }) => (
  <Text fontSize="xs" fontWeight="semibold" letterSpacing="wider" textTransform="uppercase" color="fg.muted">
    {props.children}
  </Text>
);

const step = (value: number, delta: number) => Math.round((value + delta) * 100) / 100;

/** Keeps partial hex text while typing; Enter or leaving commits a complete colour, otherwise the last one returns. */
const HexInput = (props: { label: string; value: string; onCommit(value: string): void }) => {
  const { label, value, onCommit } = props;
  const [draft, setDraft] = useState({ source: value, text: value });
  const text = draft.source === value ? draft.text : value;
  const restore = () => setDraft({ source: value, text: value });
  const commit = () => {
    const hex = (text.startsWith("#") ? text : `#${text}`).toLowerCase();
    if (/^#[0-9a-f]{6}$/.test(hex) && hex !== value) onCommit(hex);
    else restore();
  };
  return (
    <Input
      aria-label={label}
      size="xs"
      w="24"
      fontFamily="mono"
      value={text}
      onChange={(event) => setDraft({ source: value, text: event.target.value })}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") commit();
        if (event.key === "Escape") restore();
      }}
    />
  );
};

export const KilnInspector = (props: { input: ExampleViewInput }) => {
  const { input } = props;
  const state = useExampleStore(kilnStore);
  const selectedId = usePageSelection(input.host) ?? kilnObjects[0].id;
  const object = kilnObjects.find((item) => item.id === selectedId) ?? kilnObjects[0];
  const objectState = kilnObjectState(state, object.id);
  const pose = kilnPositionAt(objectState, state.frame);
  const setAxis = (axis: number, value: number) => {
    const next = [...pose] as KilnVector;
    next[axis] = value;
    keyKilnPosition(object.id, next);
  };
  return (
    <Stack h="full" gap="0" fontFamily="heading">
      <HStack h="10" px="sm" gap="xs" flexShrink={0} borderBottomWidth="1px" borderColor="border.subtle">
        <ExampleIcon name="SlidersHorizontal" size={14} />
        <Text fontWeight="bold">Scene inspector</Text>
      </HStack>
      <ScrollArea flex="1" minH="0">
        <Stack p="md" gap="md">
          <Micro>Scene collection</Micro>
          <Stack as="nav" aria-label="Scene collection" gap="1" mt="-xs">
            {kilnObjects.map((item) => (
              <RowButton
                key={item.id}
                aria-pressed={item.id === object.id}
                gap="xs"
                h="9"
                px="xs"
                borderRadius="xs"
                bg={item.id === object.id ? "bg.active" : undefined}
                _hover={{ bg: item.id === object.id ? "bg.active" : "bg.hover" }}
                onClick={() => void input.host.page.updateParams({ selection: item.id })}
              >
                <ExampleIcon name={item.icon} size={15} />
                <Text fontWeight="medium">{item.name}</Text>
              </RowButton>
            ))}
          </Stack>
          <Separator />
          <Text as="h2" fontSize="xl" fontWeight="bold">
            {object.name}
          </Text>
          <Micro>Position</Micro>
          {/* Wraps rather than squeezing the values when the inspector is narrowed. */}
          <SimpleGrid minChildWidth="5.5rem" gap="1.5" mt="-xs">
            {(["X", "Y", "Z"] as const).map((axis, index) => (
              <Field.Root key={axis} gap="1" minW="0">
                <Field.Label fontFamily="mono" fontSize="xs" color="fg.muted">
                  {axis}
                </Field.Label>
                <Group attached w="full">
                  <IconButton
                    aria-label={`Decrease ${object.name} position ${axis}`}
                    size="xs"
                    variant="outline"
                    onClick={() => setAxis(index, step(pose[index], -0.1))}
                  >
                    <ExampleIcon name="Minus" />
                  </IconButton>
                  <NumberInput.Root
                    key={`${object.id}-${state.frame}`}
                    size="xs"
                    flex="1"
                    minW="0"
                    step={0.01}
                    value={String(Number(pose[index].toFixed(2)))}
                    onValueChange={({ valueAsNumber }) => {
                      if (Number.isFinite(valueAsNumber)) setAxis(index, valueAsNumber);
                    }}
                  >
                    <NumberInput.Input
                      aria-label={`${object.name} position ${axis}`}
                      minW="0"
                      textAlign="center"
                      px="1"
                    />
                  </NumberInput.Root>
                  <IconButton
                    aria-label={`Increase ${object.name} position ${axis}`}
                    size="xs"
                    variant="outline"
                    onClick={() => setAxis(index, step(pose[index], 0.1))}
                  >
                    <ExampleIcon name="Plus" />
                  </IconButton>
                </Group>
              </Field.Root>
            ))}
          </SimpleGrid>
          <HStack justify="space-between" gap="xs">
            <Text>Material</Text>
            <HStack gap="1">
              <HexInput
                label={`${object.name} material hex`}
                value={objectState.color}
                onCommit={(color) => setKilnColor(object.id, color)}
              />
              <Input
                type="color"
                aria-label={`${object.name} material`}
                size="xs"
                w="8"
                p="0.5"
                value={objectState.color}
                onChange={(event) => setKilnColor(object.id, event.target.value)}
              />
            </HStack>
          </HStack>
          <Button variant="outline" size="sm" onClick={() => keyKilnPosition(object.id, pose)}>
            <ExampleIcon name="Diamond" size={13} /> Set position key
          </Button>
        </Stack>
      </ScrollArea>
    </Stack>
  );
};
