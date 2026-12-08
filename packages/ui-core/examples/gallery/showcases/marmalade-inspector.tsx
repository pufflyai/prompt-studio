import {
  Badge,
  Button,
  CompactNumberField,
  EmptyState,
  Input,
  type NavigationItem,
  NavigationTree,
  ParamEditor,
  ParamEditorColorField,
  ParamEditorField,
  ParamEditorGroup,
  ParamEditorRangeField,
  ParamEditorSelectField,
} from "@pstdio/ui-core/components";
import {
  Panel,
  ToolbarSpacer,
  useStackedWorkbench,
  WorkbenchBody,
  WorkbenchFooter,
  WorkbenchIconButton,
  WorkbenchScroll,
  WorkbenchSectionSplit,
  WorkbenchToolbar,
} from "@pstdio/ui-core/workbench";
import { Copy, Eye, EyeOff, Lock, LockOpen, Plus, Sparkles, Trash2, Type } from "lucide-react";
import { type Layer, layerIcons } from "./marmalade-layers";
import { textAlignments, textFonts, textWeights } from "./marmalade-text";

const dimensions = [
  { key: "x", label: "X" },
  { key: "y", label: "Y" },
  { key: "width", label: "W", min: 1 },
  { key: "height", label: "H", min: 1 },
] as const;

const LayerProperties = ({ layer, onChange }: { layer: Layer; onChange: (patch: Partial<Layer>) => void }) => (
  <ParamEditor>
    <ParamEditorField label="Name" layout="stacked">
      <Input value={layer.name} readOnly={layer.locked} onChange={(event) => onChange({ name: event.target.value })} />
    </ParamEditorField>
    <ParamEditorGroup label="Transform" columns={2}>
      {dimensions.map(({ key, label, ...bounds }) => (
        <CompactNumberField
          key={key}
          label={label}
          value={Math.round(layer[key])}
          min={"min" in bounds ? bounds.min : undefined}
          readOnly={layer.locked}
          onCommit={(value) => onChange({ [key]: value })}
        />
      ))}
    </ParamEditorGroup>
    <ParamEditorGroup label="Appearance">
      <ParamEditorRangeField
        label="Opacity (%)"
        value={Math.round(layer.opacity * 100)}
        min={0}
        max={100}
        readOnly={layer.locked}
        onCommit={(opacity) => onChange({ opacity: opacity / 100 })}
      />
      {layer.kind !== "image" && layer.kind !== "text" && (
        <ParamEditorColorField
          label="Fill color"
          value={layer.fill}
          readOnly={layer.locked}
          onValueCommit={(fill) => onChange({ fill })}
        />
      )}
    </ParamEditorGroup>
    {layer.kind === "text" && (
      <ParamEditorGroup label="Typography">
        <ParamEditorSelectField
          label="Typeface"
          value={layer.fontFamily ?? "sans-serif"}
          options={textFonts}
          disabled={layer.locked}
          onChange={(fontFamily) => onChange({ fontFamily })}
        />
        <ParamEditorSelectField
          label="Weight"
          value={layer.fontWeight ?? "400"}
          options={textWeights}
          disabled={layer.locked}
          onChange={(fontWeight) => onChange({ fontWeight })}
        />
        <CompactNumberField
          label="Font size"
          value={layer.fontSize ?? 36}
          min={1}
          max={500}
          readOnly={layer.locked}
          onCommit={(fontSize) => onChange({ fontSize })}
        />
        <ParamEditorColorField
          label="Text color"
          value={layer.fill}
          readOnly={layer.locked}
          onValueCommit={(fill) => onChange({ fill })}
        />
        <ParamEditorSelectField
          label="Alignment"
          value={layer.textAlign ?? "start"}
          options={textAlignments}
          disabled={layer.locked}
          onChange={(textAlign) => onChange({ textAlign })}
        />
      </ParamEditorGroup>
    )}
  </ParamEditor>
);

export const Inspector = ({
  layers,
  current,
  onSelect,
  onUpdate,
  onAddText,
  onEditText,
  onEffects,
  onDuplicate,
  onDelete,
}: {
  layers: readonly Layer[];
  current?: Layer;
  onSelect: (id: string) => void;
  onUpdate: (id: string, patch: Partial<Layer>) => void;
  onAddText: () => void;
  onEditText: (id: string) => void;
  onEffects: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) => {
  const stacked = useStackedWorkbench();
  const items = [...layers].reverse().map((layer): NavigationItem => {
    const Icon = layerIcons[layer.kind];
    return {
      value: layer.id,
      label: layer.name || "Untitled layer",
      icon: <Icon aria-hidden="true" />,
      trailing: layer.locked ? <Lock aria-label="Locked" /> : !layer.visible && <EyeOff aria-label="Hidden" />,
      actions: [
        ...(layer.kind === "text" && layer.visible && !layer.locked
          ? [{ label: "Edit text", icon: Type, run: () => requestAnimationFrame(() => onEditText(layer.id)) }]
          : []),
        {
          label: layer.visible ? "Hide layer" : "Show layer",
          icon: layer.visible ? EyeOff : Eye,
          run: () => onUpdate(layer.id, { visible: !layer.visible }),
        },
        {
          label: layer.locked ? "Unlock layer" : "Lock layer",
          icon: layer.locked ? LockOpen : Lock,
          run: () => onUpdate(layer.id, { locked: !layer.locked }),
        },
      ],
    };
  });

  return (
    <Panel aria-label="Inspector">
      <WorkbenchSectionSplit
        label="Inspector layout"
        handle="Resize layers and properties"
        secondarySize={stacked ? 48 : 31}
        primary={
          <WorkbenchBody
            label="Properties"
            header={
              <WorkbenchToolbar bordered>
                <strong>Properties</strong>
                <ToolbarSpacer />
                {current && <LayerType layer={current} />}
                {current?.locked && <Badge tone="outline">Locked</Badge>}
              </WorkbenchToolbar>
            }
          >
            <WorkbenchScroll label="Layer properties">
              {current ? (
                <LayerProperties key={current.id} layer={current} onChange={(patch) => onUpdate(current.id, patch)} />
              ) : (
                <EmptyState>Select a layer to edit its properties.</EmptyState>
              )}
            </WorkbenchScroll>
          </WorkbenchBody>
        }
        secondary={
          <WorkbenchBody
            label="Layers"
            header={
              <WorkbenchToolbar bordered>
                <strong>Layers</strong>
              </WorkbenchToolbar>
            }
            footer={
              <WorkbenchFooter aria-label="Layer actions">
                <Button
                  aria-label="Layer effects"
                  aria-haspopup="dialog"
                  disabled={current?.kind !== "text" || current.locked}
                  data-variant="ghost"
                  data-size="xs"
                  onClick={onEffects}
                >
                  <Sparkles aria-hidden="true" />
                  Effects
                </Button>
                <ToolbarSpacer />
                <WorkbenchIconButton aria-label="Add text layer" onClick={onAddText}>
                  <Plus aria-hidden="true" />
                </WorkbenchIconButton>
                <WorkbenchIconButton
                  aria-label="Duplicate layer"
                  disabled={!current || current.locked}
                  onClick={onDuplicate}
                >
                  <Copy aria-hidden="true" />
                </WorkbenchIconButton>
                <WorkbenchIconButton aria-label="Delete layer" disabled={!current || current.locked} onClick={onDelete}>
                  <Trash2 aria-hidden="true" />
                </WorkbenchIconButton>
              </WorkbenchFooter>
            }
          >
            <WorkbenchScroll label="Layer list">
              {items.length ? (
                <NavigationTree label="Document layers" items={items} value={current?.id} onSelect={onSelect} flat />
              ) : (
                <EmptyState>No layers</EmptyState>
              )}
            </WorkbenchScroll>
          </WorkbenchBody>
        }
      />
    </Panel>
  );
};

const LayerType = ({ layer }: { layer: Layer }) => {
  const Icon = layerIcons[layer.kind];
  return <Icon aria-label={`${layer.kind} layer`} role="img" />;
};
