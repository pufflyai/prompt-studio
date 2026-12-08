import { Box } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { standardResourceIcons } from "@pstdio/workbench";
import { createDashboardResource } from "@/shared/app/resources";
import type { DashboardProject } from "../data/project-data";
import { ProjectPickerRows, type ProjectPickerRowsProps } from "./project-picker-widget";

const project = (id: string, name: string, folderPath: string | null): DashboardProject => ({
  id,
  name,
  folderPath,
  createdAt: "",
  updatedAt: "",
  resource: createDashboardResource("project", id, name, standardResourceIcons.project, id),
});
const projects = [
  project("prompt-studio", "Prompt Studio", null),
  project("granite", "Granite", null),
  project("docufin", "Docufin", "~/Projects/docufin"),
  project("scratchpad", "Scratchpad", "~/Documents/scratchpad"),
];
const signedOut: ProjectPickerRowsProps["cloudState"] = () => ({ signedIn: false, cloud: false });
const meta = {
  title: "UI V1/Product/Projects/Project picker rows",
  component: ProjectPickerRows,
  decorators: [
    (Story) => (
      <Box w="md">
        <Story />
      </Box>
    ),
  ],
  args: {
    projects,
    selectedProjectId: "prompt-studio",
    searchTerm: "",
    onSelectProject: () => {},
    cloudState: signedOut,
  },
} satisfies CanvasMeta<typeof ProjectPickerRows>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const SignedOut: Story = {
  id: "projects-project-picker-rows--signed-out",
};
