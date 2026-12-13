import { Box, Button, chakra, HStack, SimpleGrid, Stack, Text } from "@chakra-ui/react";
import { NumberInput, ParamEditor } from "@pstdio/ui/param-editor";
import type { ReactNode } from "react";
import type {
  MarmaladeProperties as LayerProperties,
  MarmaladeAction,
  MarmaladeLayer,
  MarmaladeState,
} from "./marmalade.types";
import { marmaladeLayerDimension } from "./marmalade-layer-properties";
import { defaultAdjustments, marmaladeLocked } from "./marmalade-layers";
import { MarmaladePropertyInput } from "./marmalade-property-input";
import { MarmaladeSelectionProperties } from "./marmalade-selection-properties";
import { marmaladeStore } from "./marmalade-store";

interface FieldProps {
  label: string;
  value: string | number;
  numeric?: boolean;
  disabled?: boolean;
  min?: number;
  max?: number;
  required?: boolean;
  /** Puts the label beside the value, as the showcase's compact property rows do. */
  inline?: boolean;
  /** Accessible name when the visible label is an abbreviation. */
  name?: string;
  action(value: string): MarmaladeAction | undefined;
}
const Field = (props: FieldProps) => {
  const { label, value, numeric, disabled, min, max, required, inline, name, action } = props;
  const accessibleName = name ?? `Layer ${label === "X" || label === "Y" ? label : label.toLowerCase()}`;
  const id = `marmalade-${label.toLowerCase().replaceAll(" ", "-")}`;
  // The shared input uses a zero step to accept decimals without quantizing them.
  return (
    <Stack direction={inline ? "row" : "column"} align={inline ? "center" : "stretch"} gap="2xs" minW="0">
      <chakra.label htmlFor={id} color="fg.muted" fontSize="xs" flexShrink={0} minW={inline ? "4" : undefined}>
        {label}
      </chakra.label>
      {numeric ? (
        <NumberInput
          id={id}
          name={accessibleName}
          description=""
          defaultValue={Number(value)}
          min={min}
          max={max}
          step={0}
          size="xs"
          hideLabel
          fullWidth
          hideSlider
          disabled={disabled}
          onPreview={(next) => {
            const input = action(String(next));
            if (input) return marmaladeStore.preview(input, "defocus");
          }}
          onChange={() => marmaladeStore.commitPreview()}
          onCancel={() => marmaladeStore.cancelPreview()}
        />
      ) : (
        <MarmaladePropertyInput
          id={id}
          label={accessibleName}
          type={numeric ? "number" : "text"}
          value={value}
          disabled={disabled}
          min={min}
          max={max}
          required={required}
          onPreview={(value) => {
            const next = action(value);
            if (next) return marmaladeStore.preview(next, "defocus");
          }}
          onEdit={() => marmaladeStore.commitPreview()}
          onCancel={() => marmaladeStore.cancelPreview()}
        />
      )}
    </Stack>
  );
};
const Section = (props: { title: string; children: ReactNode }) => (
  <Stack as="section" aria-label={props.title} gap="sm" pt="sm" borderTopWidth="1px" borderColor="border.subtle">
    <Text as="h3" fontSize="xs" fontWeight="semibold">
      {props.title}
    </Text>
    {props.children}
  </Stack>
);

export const MarmaladeProperties = (props: { state: MarmaladeState; layer: MarmaladeLayer }) => {
  const { state, layer } = props;
  const disabled = marmaladeLocked(state, layer);
  const dispatch = (action: MarmaladeAction) => marmaladeStore.dispatch(action);
  const properties = (changes: Partial<LayerProperties>) => ({
    type: "properties" as const,
    id: layer.id,
    changes,
  });
  const property = (changes: Partial<LayerProperties>) => dispatch(properties(changes));
  const number = (raw: string, change: (value: number) => MarmaladeAction) =>
    raw && Number.isFinite(Number(raw)) ? change(Number(raw)) : undefined;
  const adjustment = { ...defaultAdjustments, ...layer.adjustments };
  return (
    <Stack gap="sm" p="sm" borderBottomWidth="1px" borderColor="border.subtle">
      <Field label="Name" value={layer.name} disabled={disabled} required action={(name) => properties({ name })} />
      <Section title="Transform">
        <SimpleGrid columns={2} gap="sm">
          {(["x", "y"] as const).map((axis) => (
            <Field
              key={axis}
              label={axis.toUpperCase()}
              value={layer[axis]}
              numeric
              inline
              disabled={disabled}
              action={(raw) => number(raw, (value) => ({ type: "position", id: layer.id, [axis]: value }))}
            />
          ))}
          {(["width", "height"] as const).map((key) => (
            <Field
              key={key}
              label={key === "width" ? "W" : "H"}
              name={key === "width" ? "Layer width" : "Layer height"}
              value={layer[key]}
              numeric
              inline
              {...marmaladeLayerDimension}
              disabled={disabled || layer.kind === "group"}
              action={(raw) => number(raw, (value) => properties({ [key]: value }))}
            />
          ))}
          <Field
            label="R"
            name="Layer rotation"
            value={layer.rotation ?? 0}
            numeric
            inline
            min={-360}
            max={360}
            disabled={disabled || layer.kind === "group"}
            action={(raw) => number(raw, (rotation) => properties({ rotation }))}
          />
        </SimpleGrid>
      </Section>
      <Section title="Appearance">
        <MarmaladeSelectionProperties state={state} />
      </Section>
      {layer.kind === "text" ? (
        <Section title="Typography">
          <Field
            label="Text"
            value={layer.text ?? ""}
            disabled={disabled}
            action={(text) => ({ type: "text", id: layer.id, text })}
          />
          <Stack gap="sm">
            <Field
              label="Font size"
              value={layer.fontSize ?? layer.height * 0.8}
              numeric
              inline
              min={1}
              max={500}
              disabled={disabled}
              action={(raw) => number(raw, (fontSize) => properties({ fontSize }))}
            />
            {/* Param rows pad themselves; pull them flush with the section so labels line up. */}
            <Box mx="-sm">
              <ParamEditor
                variant="small"
                fullWidth
                readOnly={disabled}
                params={[
                  {
                    id: "fontFamily",
                    name: "Typeface",
                    type: "selection",
                    defaultValue: layer.fontFamily ?? "sans-serif",
                    options: [
                      { id: "sans-serif", name: "Sans serif" },
                      { id: "serif", name: "Serif" },
                      { id: "monospace", name: "Monospace" },
                    ],
                  },
                  {
                    id: "fontWeight",
                    name: "Weight",
                    type: "selection",
                    defaultValue: layer.fontWeight ?? "400",
                    options: [
                      { id: "400", name: "Regular" },
                      { id: "600", name: "Semibold" },
                      { id: "700", name: "Bold" },
                    ],
                  },
                  { id: "color", name: "Text color", type: "color", defaultValue: layer.color ?? "#ffffff" },
                  {
                    id: "align",
                    name: "Alignment",
                    type: "selection",
                    defaultValue: layer.align ?? "left",
                    options: [
                      { id: "left", name: "Left" },
                      { id: "center", name: "Center" },
                      { id: "right", name: "Right" },
                    ],
                  },
                ]}
                onChange={(id, value) => property({ [id]: String(value) } as Partial<LayerProperties>)}
              />
            </Box>
          </Stack>
        </Section>
      ) : null}
      {layer.kind === "brush" ? (
        <Field
          label="Stroke width"
          value={layer.strokeWidth ?? 8}
          numeric
          disabled={disabled}
          min={1}
          max={100}
          action={(raw) => number(raw, (strokeWidth) => properties({ strokeWidth }))}
        />
      ) : null}
      {layer.kind === "shape" || layer.kind === "brush" ? (
        <ParamEditor
          variant="small"
          fullWidth
          readOnly={disabled}
          params={[
            {
              id: "color",
              name: "Fill color",
              type: "color",
              defaultValue: layer.color ?? "#10263b",
            },
          ]}
          onChange={(_id, value) => property({ color: String(value) })}
        />
      ) : null}
      {layer.kind === "image" ? (
        <>
          {(["brightness", "contrast", "saturation", "blur"] as const).map((key) => (
            <Field
              key={key}
              label={key[0].toUpperCase() + key.slice(1)}
              value={adjustment[key]}
              numeric
              min={0}
              max={key === "blur" ? 30 : 200}
              disabled={disabled}
              action={(raw) =>
                number(raw, (value) => ({ type: "adjustments", id: layer.id, changes: { [key]: value } }))
              }
            />
          ))}
          <HStack>
            <Button
              size="xs"
              variant="ghost"
              disabled={disabled}
              onClick={() => dispatch({ type: "adjustments", id: layer.id, changes: defaultAdjustments })}
            >
              Reset adjustments
            </Button>
          </HStack>
        </>
      ) : null}
    </Stack>
  );
};
