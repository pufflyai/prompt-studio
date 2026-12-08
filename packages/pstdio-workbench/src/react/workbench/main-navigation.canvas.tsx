import { Box } from "@chakra-ui/react";
import { createArrangementWorkbench } from "pstdio-dashboard/workbench-source/shell/region/panel-arrangement-workbench.tsx";
import { WorkbenchThemeProvider } from "pstdio-dashboard/workbench-source/shell/theme/workbench-theme-provider.tsx";
import { Workbench } from "pstdio-dashboard/workbench-source/shell/workbench/workbench.tsx";
import { useState } from "react";

export default { title: "Product/Workbench/Main navigation", fullscreen: true };
const Preview = (props: { bottom?: boolean; dark?: boolean }) => {
  const [workbench] = useState(() => {
    const core = createArrangementWorkbench();
    if (props.bottom) core.shell.repositionPanel("main", "bottom");
    return core;
  });
  return (
    <WorkbenchThemeProvider initialThemePreference={props.dark ? "pstdio-dark" : "pstdio-light"}>
      <Box h="100dvh">
        <Workbench workbench={workbench} />
      </Box>
    </WorkbenchThemeProvider>
  );
};
export const MainAboveBottom = () => <Preview />;
export const MainBelowBottom = () => <Preview bottom />;
export const MainBelowBottomDark = () => <Preview bottom dark />;
