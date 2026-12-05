import { Flex } from "@chakra-ui/react";
import type { ReactNode } from "react";
import type { WorkbenchCore } from "../../model";
import { resolveArrangement } from "../../model/registries/layout/panel-positions";
import { WorkbenchPanelDropFrame } from "../region/panel-drop-frame";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { WorkbenchActivityBar } from "./workbench-panels";

export const useWorkbenchArrangement = (workbench: WorkbenchCore) => {
  const saved = useWorkbenchStore(workbench.layout.store, (state) => state.layout.arrangement);
  return resolveArrangement(saved);
};

export const WorkbenchArrangementFrame = (props: {
  workbench: WorkbenchCore;
  activityVisible: boolean;
  children: ReactNode;
}) => {
  const { workbench, activityVisible, children } = props;
  const { activity } = useWorkbenchArrangement(workbench);
  return (
    <WorkbenchPanelDropFrame workbench={workbench} region="activity">
      <Flex
        position="relative"
        h="full"
        w="full"
        minH="0"
        minW="0"
        direction={
          { left: "row", right: "row-reverse", top: "column", bottom: "column-reverse" }[activity] as
            | "row"
            | "row-reverse"
            | "column"
            | "column-reverse"
        }
      >
        <WorkbenchActivityBar workbench={workbench} visible={activityVisible} />
        <Flex flex="1" minH="0" minW="0" overflow="hidden" position="relative">
          {children}
        </Flex>
      </Flex>
    </WorkbenchPanelDropFrame>
  );
};
