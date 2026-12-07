import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { CloudProjectFolderField } from "./cloud-project-choice";

const meta = {
  title: "UI V1/Product/Projects/Cloud project folder",
  component: CloudProjectFolderField,
  decorators: [
    (Story) => (
      <div style={{ width: "var(--pstdio-space-xl)", padding: "var(--pstdio-space-xl)" }}>
        <Story />
      </div>
    ),
  ],
  args: {
    folder: "~/Projects/Team notes",
    name: "Team notes",
    onChange: () => {},
  },
} satisfies CanvasMeta<typeof CloudProjectFolderField>;
export default meta;
type Story = CanvasFrame<typeof meta>;
/** Downloading a Cloud project, or opening one that downloaded without a folder, suggests `~/Projects/<name>`. */
export const DefaultFolder: Story = {
  id: "projects-cloud-project-folder--default-folder",
};
/** Browse picks where the new folder goes; the folder keeps its name. */
export const BrowsedLocation: Story = {
  id: "projects-cloud-project-folder--browsed-location",
  args: { folder: "/Volumes/Work/clients/Team notes" },
};
export const Disabled: Story = {
  id: "projects-cloud-project-folder--disabled",
  args: { disabled: true },
};
