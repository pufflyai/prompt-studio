import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Button } from "@ui-sdk/react/button";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { useState } from "react";
import { ListRow } from "@/components/list-row/list-row";

import { SearchModalContent } from "./search-modal-content";

const ProjectListDialog = (props: { showSearch: boolean }) => {
  const { showSearch } = props;
  const [search, setSearch] = useState("");
  const projects = ["Prompt Studio", "Design tools", "Team notes"];
  return (
    <Dialog defaultOpen>
      <DialogBackdrop />
      <DialogContent aria-label="Projects" className="pstdio-search-dialog">
        <SearchModalContent
          title="Projects"
          showSearch={showSearch}
          searchValue={search}
          searchPlaceholder="Search projects"
          searchAutoFocus
          showCloseButton
          footerEnd={
            <Button data-variant="outline" data-size="xs">
              Create project
            </Button>
          }
          onSearchChange={setSearch}
        >
          <div>
            {projects
              .filter((name) => !showSearch || name.toLowerCase().includes(search.toLowerCase()))
              .map((name) => (
                <ListRow key={name} id={name} label={name} variant="full-width" />
              ))}
          </div>
        </SearchModalContent>
      </DialogContent>
    </Dialog>
  );
};
const meta = {
  title: "UI V1/Design system/Components/Overlays/Search modal",
  component: ProjectListDialog,
  fullscreen: true,
  args: { showSearch: true },
} satisfies CanvasMeta<typeof ProjectListDialog>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const Searchable: Story = {
  id: "overlays-search-modal-content--searchable",
};
export const WithoutSearch: Story = {
  id: "overlays-search-modal-content--without-search",
  args: { showSearch: false },
};
