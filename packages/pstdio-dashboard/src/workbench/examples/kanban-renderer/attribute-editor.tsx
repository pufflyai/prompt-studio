import { ScopedMenu as Menu, Portal, ScrollArea, Switch } from "@pstdio/ui";
import type {
  AttributeDescriptor,
  AttributeKind,
  AttributeType,
  EnumOption,
  EnumOptions,
} from "@pstdio/ui/kanban-renderer";
import { isEnumOptionsSource } from "@pstdio/ui/kanban-renderer";
import { Badge } from "@pstdio/ui-core/components";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Input as SdkInput } from "@ui-sdk/react/input";
import { Circle, Plus, Trash2 } from "lucide-react";
import { useSyncExternalStore } from "react";
import { storySchemaStore } from "./mock-data";

const COLOR_PALETTE = ["gray", "red", "orange", "yellow", "green", "teal", "blue", "cyan", "purple", "pink"] as const;

const KIND_OPTIONS: { value: AttributeKind; label: string }[] = [
  { value: "enum", label: "Enum" },
  { value: "enum-multi", label: "Enum (multi)" },
  { value: "string", label: "String" },
  { value: "date", label: "Date" },
  { value: "number", label: "Number" },
  { value: "user", label: "User" },
];

const TOGGLE_FIELDS: { id: "filterable" | "groupable" | "sortable" | "displayable"; label: string }[] = [
  { id: "filterable", label: "Filterable" },
  { id: "groupable", label: "Groupable" },
  { id: "sortable", label: "Sortable" },
  { id: "displayable", label: "Displayable" },
];

const slugify = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

const ensureArrayOptions = (options: EnumOptions): EnumOption[] =>
  isEnumOptionsSource(options) ? options.getSnapshot() : options;

const ensureUniqueId = (base: string, taken: Set<string>) => {
  if (base && !taken.has(base)) return base;
  let counter = 2;
  const stem = base || "attribute";
  let candidate = `${stem}_${counter}`;
  while (taken.has(candidate)) {
    counter += 1;
    candidate = `${stem}_${counter}`;
  }
  return candidate;
};

const buildDefaultTypeForKind = (kind: AttributeKind): AttributeType => {
  if (kind === "enum" || kind === "enum-multi") {
    return { kind, options: [{ value: "option_1", label: "Option 1", color: "gray" }] };
  }
  return { kind };
};

interface ColorPickerProps {
  value: string | undefined;
  onChange: (color: string) => void;
}

const ColorPicker = (props: ColorPickerProps) => {
  const color = props.value ?? "gray";

  return (
    <Menu.Root>
      <Menu.Trigger asChild>
        <SdkButton aria-label="Pick color" data-variant="ghost" data-size="xs">
          <Circle
            aria-hidden="true"
            style={{
              width: "14px",
              height: "14px",
              flexShrink: 0,
              color: `var(--pstdio-swatch-${color})`,
              fill: `var(--pstdio-swatch-${color})`,
            }}
          />
        </SdkButton>
      </Menu.Trigger>
      <Portal>
        <Menu.Positioner>
          <Menu.Content minW="140px" bg="bg">
            {COLOR_PALETTE.map((entry) => (
              <Menu.Item key={entry} value={entry} onClick={() => props.onChange(entry)}>
                <div className="dashboard-row" style={{ gap: "var(--pstdio-space-md)" }}>
                  <Circle
                    aria-hidden="true"
                    style={{
                      width: "14px",
                      height: "14px",
                      flexShrink: 0,
                      color: `var(--pstdio-swatch-${entry})`,
                      fill: `var(--pstdio-swatch-${entry})`,
                    }}
                  />
                  <p className="dashboard-label-small" style={{ fontWeight: 400 }}>
                    {entry}
                  </p>
                </div>
              </Menu.Item>
            ))}
          </Menu.Content>
        </Menu.Positioner>
      </Portal>
    </Menu.Root>
  );
};

interface KindMenuProps {
  value: AttributeKind;
  onChange: (kind: AttributeKind) => void;
}

const KindMenu = (props: KindMenuProps) => {
  const current = KIND_OPTIONS.find((option) => option.value === props.value);

  return (
    <Menu.Root>
      <Menu.Trigger asChild>
        <SdkButton data-size="xs" data-variant="outline">
          {current?.label ?? props.value}
        </SdkButton>
      </Menu.Trigger>
      <Portal>
        <Menu.Positioner>
          <Menu.Content minW="180px" bg="bg">
            {KIND_OPTIONS.map((option) => (
              <Menu.Item key={option.value} value={option.value} onClick={() => props.onChange(option.value)}>
                <p className="dashboard-label-small" style={{ fontWeight: 400 }}>
                  {option.label}
                </p>
              </Menu.Item>
            ))}
          </Menu.Content>
        </Menu.Positioner>
      </Portal>
    </Menu.Root>
  );
};

interface EnumOptionsEditorProps {
  options: EnumOptions;
  onChange: (next: EnumOption[]) => void;
}

const EnumOptionsEditor = (props: EnumOptionsEditorProps) => {
  const options = ensureArrayOptions(props.options);

  const update = (index: number, patch: Partial<EnumOption>) => {
    props.onChange(options.map((option, i) => (i === index ? { ...option, ...patch } : option)));
  };

  const remove = (index: number) => {
    props.onChange(options.filter((_, i) => i !== index));
  };

  const add = () => {
    const taken = new Set(options.map((option) => option.value));
    const value = ensureUniqueId(`option_${options.length + 1}`, taken);
    props.onChange([...options, { value, label: `Option ${options.length + 1}`, color: "gray" }]);
  };

  return (
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
      <div className="dashboard-row" style={{ gap: "var(--ui-spacing)", justifyContent: "space-between" }}>
        <p className="dashboard-label-caption" style={{ fontWeight: 500, color: "var(--ui-muted-foreground)" }}>
          Options
        </p>
        <SdkButton data-size="xs" data-variant="ghost" onClick={add}>
          <Plus aria-hidden="true" style={{ width: "12px", height: "12px", flexShrink: 0 }} />
          Add option
        </SdkButton>
      </div>
      {options.length === 0 ? (
        <p className="dashboard-label-caption" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
          No options. Add one above.
        </p>
      ) : null}
      {options.map((option, index) => (
        <div key={index} className="dashboard-row" style={{ gap: "var(--pstdio-space-xs)" }}>
          <ColorPicker value={option.color} onChange={(color) => update(index, { color })} />
          <SdkInput
            data-size="xs"
            placeholder="Label"
            value={option.label}
            onChange={(event) => update(index, { label: event.currentTarget.value })}
          />
          <SdkInput
            data-size="xs"
            placeholder="value"
            value={option.value}
            onChange={(event) => update(index, { value: event.currentTarget.value })}
          />
          <SdkButton
            aria-label="Remove option"
            data-variant="ghost"
            data-size="xs"
            onClick={() => remove(index)}
            style={{ color: "var(--ui-destructive)" }}
          >
            <Trash2 aria-hidden="true" style={{ width: "14px", height: "14px", flexShrink: 0 }} />
          </SdkButton>
        </div>
      ))}
    </div>
  );
};

interface AttributeRowProps {
  attribute: AttributeDescriptor;
  onChange: (next: AttributeDescriptor) => void;
  onRemove: () => void;
}

const AttributeRow = (props: AttributeRowProps) => {
  const { attribute, onChange, onRemove } = props;

  const setKind = (kind: AttributeKind) => {
    if (kind === attribute.type.kind) return;
    onChange({ ...attribute, type: buildDefaultTypeForKind(kind) });
  };

  const setOptions = (next: EnumOption[]) => {
    if (attribute.type.kind !== "enum" && attribute.type.kind !== "enum-multi") return;
    onChange({ ...attribute, type: { kind: attribute.type.kind, options: next } });
  };

  const isEnum = attribute.type.kind === "enum" || attribute.type.kind === "enum-multi";
  // Source-backed options aren't editable inline — surface that as a hint
  // instead of pretending the inputs would round-trip.
  const sourceBacked =
    isEnum && isEnumOptionsSource((attribute.type as Extract<AttributeType, { kind: "enum" | "enum-multi" }>).options);

  return (
    <div
      className="dashboard-stack"
      style={{
        gap: "var(--pstdio-space-md)",
        padding: "var(--pstdio-space-lg)",
        borderWidth: "1px",
        borderStyle: "solid",
        borderRadius: "var(--ui-radius)",
        backgroundColor: "var(--pstdio-surface-subtle)",
      }}
    >
      <div className="dashboard-row" style={{ gap: "var(--pstdio-space-md)" }}>
        <SdkInput
          data-size="sm"
          placeholder="Label"
          value={attribute.label}
          onChange={(event) => onChange({ ...attribute, label: event.currentTarget.value })}
        />
        <SdkInput
          data-size="sm"
          placeholder="id"
          value={attribute.id}
          onChange={(event) => onChange({ ...attribute, id: event.currentTarget.value })}
        />
        <KindMenu value={attribute.type.kind} onChange={setKind} />
        <SdkButton
          aria-label="Remove attribute"
          data-variant="ghost"
          data-size="sm"
          onClick={onRemove}
          style={{ color: "var(--ui-destructive)" }}
        >
          <Trash2 aria-hidden="true" style={{ width: "14px", height: "14px", flexShrink: 0 }} />
        </SdkButton>
      </div>

      <div className="dashboard-row" style={{ gap: "var(--pstdio-space-xl)", flexWrap: "wrap" }}>
        {TOGGLE_FIELDS.map((field) => (
          <div key={field.id} className="dashboard-row" style={{ gap: "var(--pstdio-space-xs)" }}>
            <Switch
              size="sm"
              checked={Boolean(attribute[field.id])}
              onCheckedChange={(details) => onChange({ ...attribute, [field.id]: details.checked })}
            />
            <p className="dashboard-label-caption" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
              {field.label}
            </p>
          </div>
        ))}
      </div>

      {isEnum && sourceBacked ? (
        <Badge tone="primary" style={{ alignSelf: "flex-start" }}>
          Options come from a live source
        </Badge>
      ) : null}
      {isEnum && !sourceBacked ? (
        <EnumOptionsEditor
          options={(attribute.type as Extract<AttributeType, { kind: "enum" | "enum-multi" }>).options}
          onChange={setOptions}
        />
      ) : null}
    </div>
  );
};

export const AttributeEditor = () => {
  const attributes = useSyncExternalStore(
    storySchemaStore.source.subscribe,
    storySchemaStore.source.getSnapshot,
    storySchemaStore.source.getSnapshot,
  );

  const replaceAt = (index: number, next: AttributeDescriptor) => {
    storySchemaStore.setAttributes(attributes.map((entry, i) => (i === index ? next : entry)));
  };

  const removeAt = (index: number) => {
    storySchemaStore.setAttributes(attributes.filter((_, i) => i !== index));
  };

  const addAttribute = () => {
    const taken = new Set(attributes.map((entry) => entry.id));
    const id = ensureUniqueId(`attribute_${attributes.length + 1}`, taken);
    const next: AttributeDescriptor = {
      id,
      label: `Attribute ${attributes.length + 1}`,
      type: buildDefaultTypeForKind("enum"),
      filterable: true,
      groupable: true,
      displayable: true,
    };
    storySchemaStore.setAttributes([...attributes, next]);
  };

  const reset = () => storySchemaStore.setAttributes([]);

  return (
    <ScrollArea
      contentProps={{
        style: {
          padding: "var(--pstdio-space-md)",
          display: "flex",
          flexDirection: "column",
          gap: "var(--pstdio-space-sm)",
        },
      }}
      style={{ maxHeight: "80vh" }}
    >
      <div className="dashboard-row" style={{ gap: "var(--ui-spacing)", justifyContent: "space-between" }}>
        <div className="dashboard-stack" style={{ gap: 0 }}>
          <p className="dashboard-label-subtitle" style={{ fontWeight: 500 }}>
            Configure attributes
          </p>
          <p className="dashboard-label-caption" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
            Add, rename, change kinds, edit enum options. Everything is editable — including removing every attribute.
          </p>
        </div>
        <div className="dashboard-row" style={{ gap: "var(--pstdio-space-xs)" }}>
          <SdkButton data-size="sm" data-variant="ghost" onClick={reset}>
            Clear all
          </SdkButton>
          <SdkButton data-size="sm" data-variant="outline" onClick={addAttribute}>
            <Plus aria-hidden="true" style={{ width: "14px", height: "14px", flexShrink: 0 }} />
            Add attribute
          </SdkButton>
        </div>
      </div>
      {attributes.length === 0 ? (
        <div
          style={{
            borderWidth: "1px",
            borderStyle: "solid",
            borderRadius: "var(--ui-radius)",
            padding: "var(--pstdio-space-xl)",
            textAlign: "center",
          }}
        >
          <p className="dashboard-label-small" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
            No attributes defined. The renderer will fall back to title-only cards.
          </p>
        </div>
      ) : null}
      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
        {attributes.map((attribute, index) => {
          const slug = slugify(attribute.label);
          const handleChange = (next: AttributeDescriptor) => {
            const proposed = { ...next };
            if (next.id === attribute.id && next.label !== attribute.label && slug && !proposed.id) {
              proposed.id = slug;
            }
            replaceAt(index, proposed);
          };
          return (
            <AttributeRow
              key={attribute.id || `attribute-${index}`}
              attribute={attribute}
              onChange={handleChange}
              onRemove={() => removeAt(index)}
            />
          );
        })}
      </div>
    </ScrollArea>
  );
};
