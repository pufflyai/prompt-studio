import { Badge, Box, Button, IconButton, Input, Text } from "@chakra-ui/react";
import { useExampleStore } from "../example-store";
import { ExampleIcon } from "../icon";
import { type ExampleViewInput, usePageSelection } from "../view-context";
import { type KilnObject, type KilnVector, kilnObjects } from "./kiln-data";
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
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-md)" }}>
      <Text textStyle="paragraph/XS/semibold">{label}</Text>
      <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)" }}>
        {(["X", "Y", "Z"] as const).map((axis, index) => (
          <div
            key={axis}
            style={{ display: "flex", alignItems: "center", flex: "1", minWidth: 0, gap: "var(--pstdio-space-xs)" }}
          >
            <Text color={axisColors[axis]} textStyle="paragraph/XS/semibold">
              {axis}
            </Text>
            <Input
              aria-label={`${object.name} ${label.toLowerCase()} ${axis}`}
              type="number"
              size="xs"
              minW="0"
              value={value[index]}
              step={property === "rotation" ? 1 : 0.1}
              onChange={(event) => updateKilnVector(object.id, property, index, Number(event.target.value))}
            />
          </div>
        ))}
      </div>
    </div>
  );
};

const SceneOutliner = (props: { input: ExampleViewInput; selectedId: string }) => {
  const { input, selectedId } = props;
  const state = useExampleStore(kilnStore);
  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: 0, gap: 0 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "var(--pstdio-space-md, 0.5rem)",
          paddingInline: "var(--pstdio-space-lg)",
          paddingBlock: "var(--pstdio-space-md)",
          justifyContent: "space-between",
          borderBottomWidth: "1px",
          borderBottomStyle: "solid",
          borderColor: "var(--pstdio-border-subtle)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)" }}>
          <ExampleIcon name="ListTree" />
          <Text textStyle="label/XS">SCENE COLLECTION</Text>
        </div>
      </div>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          padding: "var(--pstdio-space-md)",
          gap: "var(--pstdio-space-xs)",
          overflowY: "auto",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "var(--pstdio-space-md, 0.5rem)",
            paddingInlineStart: "var(--pstdio-space-md)",
            color: "var(--ui-muted-foreground)",
          }}
        >
          <ExampleIcon name="ChevronDown" size={12} />
          <ExampleIcon name="Boxes" size={13} />
          <Text textStyle="paragraph/XS/semibold">Collection</Text>
        </div>
        {kilnObjects.map((object) => {
          const visible = state.objectStates[object.id]?.visible ?? false;
          return (
            <div key={object.id} style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-xs)" }}>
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
                <p style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{object.name}</p>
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
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const KilnInspector = (props: { input: ExampleViewInput }) => {
  const { input } = props;
  const state = useExampleStore(kilnStore);
  const selectedId = usePageSelection(input.host) ?? kilnObjects[0].id;
  const object = kilnObjects.find((item) => item.id === selectedId) ?? kilnObjects[0];
  const objectState = state.objectStates[object.id];

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        minHeight: 0,
        gap: 0,
        backgroundColor: "var(--pstdio-editor-background)",
      }}
    >
      <div
        style={{
          flexShrink: "0",
          maxHeight: "50%",
          overflowY: "auto",
          borderBottomWidth: "1px",
          borderBottomStyle: "solid",
          borderColor: "var(--ui-border)",
        }}
      >
        <SceneOutliner input={input} selectedId={selectedId} />
      </div>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          flex: "1",
          minHeight: 0,
          overflowY: "auto",
          gap: "var(--pstdio-space-2xl)",
          padding: "var(--pstdio-space-xl)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "var(--pstdio-space-md, 0.5rem)",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md, 0.5rem)", minWidth: 0 }}>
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
            <div style={{ display: "flex", flexDirection: "column", minWidth: 0, gap: 0 }}>
              <Text truncate textStyle="paragraph/S/semibold">
                {object.name}
              </Text>
              <Text color="fg.muted" textStyle="paragraph/XS/regular">
                {object.kind}
              </Text>
            </div>
          </div>
          <Badge colorPalette={objectState.visible ? "green" : "gray"} variant="subtle">
            {objectState.visible ? "Visible" : "Hidden"}
          </Badge>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xl)" }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "var(--pstdio-space-md, 0.5rem)",
              justifyContent: "space-between",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)" }}>
              <ExampleIcon name="Move3d" />
              <Text textStyle="label/XS">BASE TRANSFORM</Text>
            </div>
            <IconButton
              aria-label="Reset transform"
              size="2xs"
              variant="ghost"
              onClick={() => {
                updateKilnVector(object.id, "position", 0, object.position[0]);
                updateKilnVector(object.id, "position", 1, object.position[1]);
                updateKilnVector(object.id, "position", 2, object.position[2]);
                updateKilnVector(object.id, "rotation", 0, object.rotation[0]);
                updateKilnVector(object.id, "rotation", 1, object.rotation[1]);
                updateKilnVector(object.id, "rotation", 2, object.rotation[2]);
                updateKilnVector(object.id, "scale", 0, object.scale[0]);
                updateKilnVector(object.id, "scale", 1, object.scale[1]);
                updateKilnVector(object.id, "scale", 2, object.scale[2]);
              }}
            >
              <ExampleIcon name="RotateCcw" />
            </IconButton>
          </div>
          <VectorEditor label="Position" object={object} property="position" value={objectState.position} />
          <VectorEditor label="Rotation" object={object} property="rotation" value={objectState.rotation} />
          <VectorEditor label="Scale" object={object} property="scale" value={objectState.scale} />
        </div>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "var(--pstdio-space-lg)",
            paddingTop: "var(--pstdio-space-xl)",
            borderTopWidth: "1px",
            borderTopStyle: "solid",
            borderColor: "var(--pstdio-border-subtle)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)" }}>
            <ExampleIcon name="Gem" />
            <Text textStyle="label/XS">MATERIAL</Text>
          </div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "var(--pstdio-space-md, 0.5rem)",
              justifyContent: "space-between",
            }}
          >
            <Text color="fg.muted" textStyle="paragraph/S/regular">
              Surface
            </Text>
            <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)" }}>
              <Box boxSize="4" borderRadius="full" bg={`${object.tint}.500`} />
              <Text textStyle="paragraph/S/semibold">Kiln Clay</Text>
            </div>
          </div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "var(--pstdio-space-md, 0.5rem)",
              justifyContent: "space-between",
            }}
          >
            <Text color="fg.muted" textStyle="paragraph/S/regular">
              Roughness
            </Text>
            <Text textStyle="paragraph/S/semibold">0.42</Text>
          </div>
        </div>
      </div>
    </div>
  );
};
