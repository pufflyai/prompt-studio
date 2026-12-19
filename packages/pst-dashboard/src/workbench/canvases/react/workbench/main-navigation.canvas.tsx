import { Box, Button, Flex, Stack } from "@chakra-ui/react";
import { useRef, useState } from "react";
import { useLevelMotion } from "../../../renderers/tree/sidenav-level-transition";
import { TreeViewport } from "../../../renderers/tree/tree-viewport";
import { createArrangementWorkbench } from "../../../shell/region/panel-arrangement-workbench";
import { WorkbenchThemeProvider } from "../../../shell/theme/workbench-theme-provider";
import { Workbench } from "../../../shell/workbench/workbench";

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

export const SidenavLevelTransition = () => {
  const [depth, setDepth] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const transition = useLevelMotion(depth, false);
  return (
    <WorkbenchThemeProvider initialThemePreference="pstdio-light">
      <Flex direction="column" h="100dvh" w="16rem" p="sm" borderRightWidth="1px">
        <TreeViewport scrollRef={scrollRef} levelTransition={transition} onScroll={() => {}}>
          <Stack gap="xs">
            {depth > 0 && (
              <Button variant="ghost" onClick={() => setDepth(depth - 1)}>
                Back
              </Button>
            )}
            {depth < 2 && <Button onClick={() => setDepth(depth + 1)}>{depth ? "Open archive" : "Open pages"}</Button>}
            {["Project", "Pages", "Archive"][depth]}
          </Stack>
        </TreeViewport>
      </Flex>
    </WorkbenchThemeProvider>
  );
};
