import { Badge, Box, Button, HStack, IconButton, Input, Stack, Text } from "@chakra-ui/react";
import { NumberInputField, NumberInputRoot } from "@pstdio/ui";
import { useExampleStore } from "../example-store";
import { ExampleIcon } from "../icon";
import { type ExampleViewInput, usePageSelection } from "../view-context";
import { type KilnObject, type KilnVector, kilnObjects } from "./kiln-data";
import { kilnPositionAt } from "./kiln-position";
import { kilnStore, toggleKilnVisibility, updateKilnVector } from "./kiln-state";

const axisColors = { X: "red.fg", Y: "green.fg", Z: "blue.fg" } as const;

const VectorEditor = (props: {
  label: string;
  object: KilnObject;
  property: "position" | "rotation" | "scale";
  value: KilnVector;
}) => {
  const { label, object, property, value } = props;
  return (
    <Stack gap="xs">
      <Text textStyle="paragraph/XS/semibold">{label}</Text>
      <Stack gap="xs">
        {(["X", "Y", "Z"] as const).map((axis, index) => (
          <HStack key={axis} flex="1" minW="0" gap="2xs">
            <Text color={axisColors[axis]} textStyle="paragraph/XS/semibold">
              {axis}
            </Text>
            <NumberInputRoot
              size="xs"
              minW="0"
              flex="1"
              value={String(value[index])}
              step={property === "rotation" ? 1 : 0.01}
              onValueChange={({ valueAsNumber }) => {
                if (Number.isFinite(valueAsNumber)) updateKilnVector(object.id, property, index, valueAsNumber);
              }}
            >
              <NumberInputField aria-label={`${object.name} ${label.toLowerCase()} ${axis}`} minW="0" />
            </NumberInputRoot>
          </HStack>
        ))}
      </Stack>
    </Stack>
  );
};

const SceneOutliner = (props: { input: ExampleViewInput; selectedId: string }) => {
  const { input, selectedId } = props;
  const state = useExampleStore(kilnStore);
  return (
    <Stack minH="0" gap="0">
      <HStack px="sm" py="xs" justify="space-between" borderBottomWidth="1px" borderColor="border.subtle">
        <HStack gap="xs">
          <ExampleIcon name="ListTree" />
          <Text textStyle="label/XS">SCENE COLLECTION</Text>
        </HStack>
      </HStack>
      <Stack p="xs" gap="2xs" overflowY="auto">
        <HStack ps="xs" color="fg.muted">
          <ExampleIcon name="ChevronDown" size={12} />
          <ExampleIcon name="Boxes" size={13} />
          <Text textStyle="paragraph/XS/semibold">Collection</Text>
        </HStack>
        {kilnObjects.map((object) => {
          const visible = state.objectStates[object.id]?.visible ?? false;
          return (
            <HStack key={object.id} gap="2xs">
              <Button
                flex="1"
                minW="0"
                size="xs"
                ps="lg"
                variant={selectedId === object.id ? "subtle" : "ghost"}
                justifyContent="flex-start"
                aria-current={selectedId === object.id ? "true" : undefined}
                onClick={() => input.host.page.updateParams({ selection: object.id })}
              >
                <ExampleIcon name={object.icon} />
                <Text truncate>{object.name}</Text>
              </Button>
              <IconButton
                aria-label={`${visible ? "Hide" : "Show"} ${object.name}`}
                aria-pressed={!visible}
                size="2xs"
                variant="ghost"
                onClick={() => toggleKilnVisibility(object.id)}
              >
                <ExampleIcon name={visible ? "Eye" : "EyeOff"} />
              </IconButton>
            </HStack>
          );
        })}
      </Stack>
    </Stack>
  );
};

export const KilnInspector = (props: { input: ExampleViewInput }) => {
  const { input } = props;
  const state = useExampleStore(kilnStore);
  const selectedId = usePageSelection(input.host) ?? kilnObjects[0].id;
  const object = kilnObjects.find((item) => item.id === selectedId) ?? kilnObjects[0];
  const objectState = state.objectStates[object.id];

  return (
    <Stack h="full" minH="0" gap="0" bg="bg.panel">
      <Box flexShrink={0} maxH="50%" overflowY="auto" borderBottomWidth="1px" borderColor="border">
        <SceneOutliner input={input} selectedId={selectedId} />
      </Box>
      <Stack flex="1" minH="0" overflowY="auto" gap="lg" p="md">
        <HStack justify="space-between">
          <HStack minW="0">
            <Box
              boxSize="8"
              borderRadius="md"
              bg={`${object.tint}.500`}
              display="grid"
              placeItems="center"
              flexShrink={0}
            >
              <ExampleIcon name={object.icon} color="white" />
            </Box>
            <Stack minW="0" gap="0">
              <Text truncate textStyle="paragraph/S/semibold">
                {object.name}
              </Text>
              <Text color="fg.muted" textStyle="paragraph/XS/regular">
                {object.kind}
              </Text>
            </Stack>
          </HStack>
          <Badge colorPalette={objectState.visible ? "green" : "gray"} variant="subtle">
            {objectState.visible ? "Visible" : "Hidden"}
          </Badge>
        </HStack>
        <Stack gap="md">
          <HStack justify="space-between">
            <HStack gap="xs">
              <ExampleIcon name="Move3d" />
              <Text textStyle="label/XS">TRANSFORM</Text>
            </HStack>
            <IconButton
              aria-label="Reset transform"
              size="2xs"
              variant="ghost"
              onClick={() => {
                kilnStore.setState((current) => ({
                  ...current,
                  playing: false,
                  objectStates: {
                    ...current.objectStates,
                    [object.id]: {
                      ...current.objectStates[object.id],
                      position: object.position,
                      rotation: object.rotation,
                      scale: object.scale,
                      positionKeys: [],
                    },
                  },
                }));
              }}
            >
              <ExampleIcon name="RotateCcw" />
            </IconButton>
          </HStack>
          <VectorEditor
            label="Position"
            object={object}
            property="position"
            value={kilnPositionAt(objectState, state.frame)}
          />
          <VectorEditor label="Rotation" object={object} property="rotation" value={objectState.rotation} />
          <VectorEditor label="Scale" object={object} property="scale" value={objectState.scale} />
        </Stack>
        <Button
          size="xs"
          variant="outline"
          onClick={() => {
            const position = kilnPositionAt(objectState, state.frame);
            updateKilnVector(object.id, "position", 0, position[0]);
          }}
        >
          <ExampleIcon name="Diamond" /> Set position key at frame {state.frame}
        </Button>
        <Stack gap="sm" pt="md" borderTopWidth="1px" borderColor="border.subtle">
          <HStack gap="xs">
            <ExampleIcon name="Gem" />
            <Text textStyle="label/XS">MATERIAL</Text>
          </HStack>
          <HStack justify="space-between">
            <Text color="fg.muted" textStyle="paragraph/S/regular">
              Surface
            </Text>
            <HStack gap="xs">
              <Input
                type="color"
                disabled={object.kind !== "mesh"}
                aria-label={`${object.name} material color`}
                value={objectState.color}
                w="12"
                p="1"
                onChange={(event) =>
                  kilnStore.setState((state) => ({
                    ...state,
                    objectStates: {
                      ...state.objectStates,
                      [object.id]: { ...state.objectStates[object.id], color: event.target.value },
                    },
                  }))
                }
              />
            </HStack>
          </HStack>
          <HStack justify="space-between">
            <Text color="fg.muted" textStyle="paragraph/S/regular">
              Roughness
            </Text>
            <Text textStyle="paragraph/S/semibold">0.42</Text>
          </HStack>
        </Stack>
      </Stack>
    </Stack>
  );
};
