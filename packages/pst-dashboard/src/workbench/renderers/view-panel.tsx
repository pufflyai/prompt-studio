import { Box } from "@chakra-ui/react";
import type { ReactNode } from "react";
import type { WorkbenchPanelRenderInput, WorkbenchRendererRegistration } from "../model";
import type { ViewPanelChild } from "./use-view-panels";

interface ViewPanelProps {
  input: WorkbenchPanelRenderInput;
  binding: WorkbenchRendererRegistration;
  panel: ViewPanelChild;
  label: string;
  narrow: boolean;
  nested: boolean;
  renderChild: (binding: WorkbenchRendererRegistration, input: WorkbenchPanelRenderInput) => ReactNode;
}

export const ViewPanel = (props: ViewPanelProps) => {
  const { input, binding, label, narrow, nested, renderChild } = props;
  const { instance } = input;
  const { id, side } = props.panel;
  const viewId = binding.id;
  return (
    <Box
      data-view-panel={id}
      role="region"
      aria-label={label}
      order={side === "left" ? -1 : 1}
      w={narrow ? "full" : "320px"}
      maxW={narrow ? "full" : "55%"}
      minW="120px"
      overflow="hidden"
      borderInline="1px solid"
      borderColor="border"
      css={{ resize: narrow ? "none" : "horizontal", direction: side === "right" ? "rtl" : "ltr" }}
    >
      <Box h="full" dir="ltr">
        {renderChild(binding, {
          ...input,
          viewId,
          statusBar: false,
          instance: {
            ...instance,
            instanceId: `${instance.instanceId}:${id}`,
            panelId: viewId,
            viewId,
            viewPanelPath: [...(instance.viewPanelPath ?? []), id],
            // Navigation, open state, and terminal lifetime follow the layout widget at any depth.
            menuOwnerWidgetId: nested ? instance.menuOwnerWidgetId : instance.instanceId,
            tab: undefined,
          },
          panel: { ...input.panel, id: viewId, rendererId: viewId },
        })}
      </Box>
    </Box>
  );
};
