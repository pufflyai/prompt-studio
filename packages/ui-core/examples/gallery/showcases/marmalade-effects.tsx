import {
  Breadcrumb,
  Button,
  DialogClose,
  ParamEditor,
  ParamEditorColorField,
  ParamEditorField,
  ParamEditorRangeField,
  Switch,
  SwitchThumb,
  Tabs,
  TabsIndicator,
  TabsList,
  TabsPanel,
  TabsTab,
} from "@pstdio/ui-core/components";
import { ToolbarSpacer, WorkbenchDialog, WorkbenchToolbar } from "@pstdio/ui-core/workbench";
import { useState } from "react";
import type { Layer } from "./marmalade-layers";
import { defaultEffects, type TextEffects } from "./marmalade-text";

interface EffectsDialogProps {
  name: string;
  effects: TextEffects;
  onChange: (effects: TextEffects) => void;
  onApply: () => void;
  onCancel: () => void;
}

export const EffectsDialog = ({ name, effects, onChange, onApply, onCancel }: EffectsDialogProps) => {
  const { glow, outline } = effects;
  const changeGlow = (patch: Partial<TextEffects["glow"]>) => onChange({ ...effects, glow: { ...glow, ...patch } });
  const changeOutline = (patch: Partial<TextEffects["outline"]>) =>
    onChange({ ...effects, outline: { ...outline, ...patch } });
  return (
    <WorkbenchDialog
      open
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
      title="Layer effects"
      size="compact"
      contentLabel="Text effects"
      footer={
        <>
          <ToolbarSpacer />
          <DialogClose data-variant="outline">Cancel</DialogClose>
          <Button data-variant="solid" onClick={onApply}>
            Apply effects
          </Button>
        </>
      }
    >
      <Tabs defaultValue="glow">
        <WorkbenchToolbar bordered>
          <TabsList aria-label="Effects">
            <TabsIndicator />
            <TabsTab value="glow">Glow</TabsTab>
            <TabsTab value="outline">Outline</TabsTab>
          </TabsList>
          <ToolbarSpacer />
          <Breadcrumb label="Selected layer" items={[{ label: name || "Untitled layer" }]} />
        </WorkbenchToolbar>
        <TabsPanel value="glow">
          <ParamEditor>
            <ParamEditorField label="Glow">
              <Switch checked={glow.enabled} onCheckedChange={(enabled) => changeGlow({ enabled })}>
                <SwitchThumb />
              </Switch>
            </ParamEditorField>
            <ParamEditorColorField
              label="Glow color"
              value={glow.color}
              disabled={!glow.enabled}
              onValueCommit={(color) => changeGlow({ color })}
            />
            <ParamEditorRangeField
              label="Glow size (px)"
              value={glow.size}
              min={1}
              max={80}
              readOnly={!glow.enabled}
              onCommit={(size) => changeGlow({ size })}
            />
            <ParamEditorRangeField
              label="Glow opacity (%)"
              value={glow.opacity}
              min={0}
              max={100}
              readOnly={!glow.enabled}
              onCommit={(opacity) => changeGlow({ opacity })}
            />
          </ParamEditor>
        </TabsPanel>
        <TabsPanel value="outline">
          <ParamEditor>
            <ParamEditorField label="Outline">
              <Switch checked={outline.enabled} onCheckedChange={(enabled) => changeOutline({ enabled })}>
                <SwitchThumb />
              </Switch>
            </ParamEditorField>
            <ParamEditorColorField
              label="Outline color"
              value={outline.color}
              disabled={!outline.enabled}
              onValueCommit={(color) => changeOutline({ color })}
            />
            <ParamEditorRangeField
              label="Outline width (px)"
              value={outline.width}
              min={1}
              max={24}
              readOnly={!outline.enabled}
              onCommit={(width) => changeOutline({ width })}
            />
          </ParamEditor>
        </TabsPanel>
      </Tabs>
    </WorkbenchDialog>
  );
};

export const useMarmaladeEffects = (layers: readonly Layer[], update: (id: string, patch: Partial<Layer>) => void) => {
  const [draft, setDraft] = useState<{ id: string; effects: TextEffects }>();
  const layer = draft && layers.find(({ id }) => id === draft.id);
  const close = () => setDraft(undefined);
  const open = (current?: Layer) => {
    if (current?.kind === "text" && !current.locked)
      setDraft({ id: current.id, effects: current.effects ?? defaultEffects });
  };
  const dialog: EffectsDialogProps | undefined = draft &&
    layer && {
      name: layer.name,
      effects: draft.effects,
      onChange: (effects) => setDraft({ ...draft, effects }),
      onApply: () => {
        if (draft.effects !== (layer.effects ?? defaultEffects)) update(layer.id, { effects: draft.effects });
        close();
      },
      onCancel: close,
    };
  const preview = draft ? layers.map((item) => (item === layer ? { ...item, effects: draft.effects } : item)) : layers;
  return { dialog, open, preview };
};
