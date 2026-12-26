import { useEffect, useId, useState } from "react";
import { getWorkbenchRenderers, type WorkbenchPanelRenderInput } from "../model";
import { treeMenuHasContent } from "../shell/panel-menu/use-panel-menu-content";
import { useTreeRead } from "./tree/use-tree-read";
import type { ResolvedViewPanel } from "./view-panel";

interface ProbeProps {
  input: WorkbenchPanelRenderInput;
  panel: ResolvedViewPanel;
  onChange(id: string, filled: boolean): void;
}

/** Reads a closed panel's tree, so its button appears only with something to open. An error shows, so it can be retried. */
const PanelContentProbe = ({ input, panel, onChange }: ProbeProps) => {
  const { workbench, instance } = input;
  const { child, binding } = panel;
  const { read } = useTreeRead(
    workbench,
    binding.id,
    instance.resource,
    binding.id,
    undefined,
    `view-panel-content:${useId()}`,
    instance,
  );
  const filled = Boolean(read.error) || Boolean(read.value && treeMenuHasContent(read.value));
  useEffect(() => onChange(child.id, filled), [onChange, child.id, filled]);
  return null;
};

/** The panels with something to show. A panel that opens by default is part of the layout, so it stays without content. */
export const useFilledPanels = (input: WorkbenchPanelRenderInput, declared: ResolvedViewPanel[]) => {
  const [filled, setFilled] = useState<Record<string, boolean>>({});
  // State setters keep their identity, so the probes report only when their answer changes.
  const [report] = useState(
    () => (id: string, next: boolean) =>
      setFilled((previous) => (previous[id] === next ? previous : { ...previous, [id]: next })),
  );
  const canBeEmpty = ({ child, binding }: ResolvedViewPanel) =>
    !child.defaultOpen &&
    Boolean(getWorkbenchRenderers(input.workbench).getTreeRenderer(binding.id)) &&
    // A view with its own controls has something to show around an empty tree.
    !input.workbench.views.getView(binding.id)?.content?.children.some(({ kind }) => kind !== "body");
  return {
    panels: declared.filter((panel) => !canBeEmpty(panel) || filled[panel.child.id]),
    probes: declared
      .filter(canBeEmpty)
      .map((panel) => <PanelContentProbe key={panel.child.id} input={input} panel={panel} onChange={report} />),
  };
};
