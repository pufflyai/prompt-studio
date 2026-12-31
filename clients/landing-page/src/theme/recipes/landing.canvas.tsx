import { Box } from "@chakra-ui/react";
import { useState } from "react";
import { ExamplesView } from "../../components/sections/examples-view";
import { WhatIsPromptStudioView } from "../../components/sections/what-is-prompt-studio-view";
import { PageScroll } from "../../components/workbench/page-scroll";
import { WorkbenchLanding } from "../../components/workbench/workbench-landing";
import { LANDING_PAGES } from "../../content/landing-pages";
import type { ToolExampleId } from "../../content/tool-examples-content";

const Recordings = () => {
  const [example, setExample] = useState<ToolExampleId>("board");
  return <ExamplesView exampleId={example} onNavigate={setExample} />;
};

export default { title: "Website/Landing/Pages and chapters", fullscreen: true };

const sections = {
  Home: "/",
  Introduction: "/what-is-prompt-studio/",
  Examples: "/examples/ticket-board/",
  Features: "/features/",
};
const widths = { Full: "full", Compact: "1199px", Narrow: "sm" };
const options = (values: Record<string, string>) => Object.keys(values).map((value) => ({ value, label: value }));

export const Desktop = {
  name: "Landing page",
  description: "Choose a starting section or scroll between sections. Narrow the column to inspect the download panel.",
  args: { section: "Home", width: "Full" },
  controls: {
    section: { type: "select", label: "Start at", options: options(sections) },
    width: { type: "select", label: "Column width", options: options(widths) },
  },
  render: ({ section, width }: { section: keyof typeof sections; width: keyof typeof widths }) => (
    <Box width={widths[width]} maxW="full" h="100dvh">
      <WorkbenchLanding
        key={section}
        initialPath={sections[section]}
        pages={LANDING_PAGES}
        initialDocument={undefined}
      />
    </Box>
  ),
};
const chapter = {
  args: { narrow: false },
  controls: { narrow: { type: "boolean", label: "Narrow column" } },
};
export const WhatIsPromptStudio = {
  ...chapter,
  name: "Introduction chapters",
  render: ({ narrow }: { narrow: boolean }) => (
    <Box width={narrow ? "80" : "full"} height="100dvh">
      <PageScroll>
        <WhatIsPromptStudioView />
      </PageScroll>
    </Box>
  ),
};
export const Examples = {
  ...chapter,
  name: "Interactive recordings",
  render: ({ narrow }: { narrow: boolean }) => (
    <Box width={narrow ? "80" : "full"} height="100dvh">
      <PageScroll>
        <Recordings />
      </PageScroll>
    </Box>
  ),
};
