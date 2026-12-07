import { Button, Icon } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { FolderGit2, GitBranch } from "lucide-react";
import { useRef, useState } from "react";
import { ListRow } from "@/components/list-row/list-row";
import { SearchableMenu, type SearchableMenuItem } from "@/components/overlays/searchable-menu";
import { SelectionInput } from "@/components/param-editor/inputs/selection-input";
import { ScopedDialog as Dialog, ScopedMenu as Menu } from "@/utils/scoped-overlays";
import { Portal } from "@/utils/ui-scope";

const branchItems: SearchableMenuItem[] = Array.from({ length: 18 }, (_, index) => {
  const branchName = index === 0 ? "main" : `feature/searchable-menu-${index}`;
  return {
    id: branchName,
    label: branchName,
    searchText: `origin/${branchName}`,
    icon: GitBranch,
    isSelected: branchName === "main",
  };
});
const repositoryItems: SearchableMenuItem[] = Array.from({ length: 12 }, (_, index) => {
  const repoName = index === 0 ? "prompt-studio" : `repo-browser-${index}`;
  return {
    id: repoName,
    label: repoName,
    searchText: `/repos/${repoName}`,
    icon: FolderGit2,
    isSelected: false,
  };
});
const meta: CanvasMeta<typeof SearchableMenu> = {
  title: "UI V1/Design system/Components/Navigation/Searchable menu",
  component: SearchableMenu,
  description:
    "Searchable selection menu for switching between local option sets. RULE: Menu item subtitles must add distinct context and never contain the same information as the title.",
  decorators: [
    (Story) => (
      <div style={{ maxWidth: "320px" }}>
        <Story />
      </div>
    ),
  ],
};
export default meta;
type Story = CanvasFrame<typeof SearchableMenu>;
export const BranchSelector: Story = {
  id: "components-navigation-searchable-menu--branch-selector",
  render: () => (
    <SearchableMenu
      trigger={<Button variant="outline">Select branch</Button>}
      items={branchItems}
      searchPlaceholder="Search branches…"
      portalled={false}
      emptyState={
        <Menu.Item value="empty" asChild>
          <ListRow
            asChild
            variant="full-width"
            label="No branches found"
            icon={<Icon as={GitBranch} boxSize="16px" />}
            disabled
          />
        </Menu.Item>
      }
    />
  ),
};
export const SwitchableLists: Story = {
  id: "components-navigation-searchable-menu--switchable-lists",
  render: () => {
    const [selectedBranch, setSelectedBranch] = useState("main");
    const [selectedRepository, setSelectedRepository] = useState("prompt-studio");
    const repositoryLabel = repositoryItems.find((item) => item.id === selectedRepository)?.label ?? selectedRepository;
    return (
      <SearchableMenu
        trigger={<Button variant="outline">Switchable menu</Button>}
        items={branchItems.map((item) => ({
          ...item,
          isSelected: item.id === selectedBranch,
          onSelect: () => setSelectedBranch(item.id),
        }))}
        searchPlaceholder="Search branches…"
        portalled={false}
        emptyState={
          <Menu.Item value="empty" asChild>
            <ListRow
              asChild
              variant="full-width"
              label="No branches found"
              icon={<Icon as={GitBranch} boxSize="16px" />}
              disabled
            />
          </Menu.Item>
        }
        parentList={{
          items: repositoryItems.map((item) => ({
            ...item,
            isSelected: item.id === selectedRepository,
          })),
          selectedLabel: repositoryLabel,
          selectedIcon: FolderGit2,
          ariaLabel: "Toggle list",
          showSearch: true,
          searchPlaceholder: "Search repositories…",
          emptyState: (
            <Menu.Item value="empty" asChild>
              <ListRow
                asChild
                variant="full-width"
                label="No repositories found"
                icon={<Icon as={FolderGit2} boxSize="16px" />}
                disabled
              />
            </Menu.Item>
          ),
          onSelect: (item) => setSelectedRepository(item.id),
        }}
      />
    );
  },
};
export const DisabledParentList: Story = {
  id: "components-navigation-searchable-menu--disabled-parent-list",
  render: () => (
    <SearchableMenu
      trigger={<Button variant="outline">Single repo</Button>}
      items={branchItems}
      searchPlaceholder="Search branches…"
      portalled={false}
      emptyState={
        <Menu.Item value="empty" asChild>
          <ListRow
            asChild
            variant="full-width"
            label="No branches found"
            icon={<Icon as={GitBranch} boxSize="16px" />}
            disabled
          />
        </Menu.Item>
      }
      parentList={{
        items: [{ id: "prompt-studio", label: "prompt-studio", icon: FolderGit2 }],
        selectedLabel: "prompt-studio",
        selectedIcon: FolderGit2,
        ariaLabel: "Toggle list",
        disabled: true,
        emptyState: (
          <Menu.Item value="empty" asChild>
            <ListRow
              asChild
              variant="full-width"
              label="No repositories found"
              icon={<Icon as={FolderGit2} boxSize="16px" />}
              disabled
            />
          </Menu.Item>
        ),
      }}
    />
  ),
};
export const PortalledInsideDialog: Story = {
  id: "components-navigation-searchable-menu--portalled-inside-dialog",
  fullscreen: true,
  render: () => {
    const dialogRef = useRef<HTMLDivElement>(null);
    const [branch, setBranch] = useState("main");
    const [tags, setTags] = useState<string[]>(["known"]);
    const [confirming, setConfirming] = useState(false);
    return (
      <Dialog.Root open modal>
        <Portal>
          <Dialog.Backdrop />
          <Dialog.Positioner>
            <Dialog.Content asChild ref={dialogRef} maxW="sm" overflow="hidden">
              <form onSubmit={(event) => event.preventDefault()}>
                <Dialog.Header>
                  <Dialog.Title>Create workspace</Dialog.Title>
                </Dialog.Header>
                <Dialog.Body>
                  <div
                    className="pstdio-stack"
                    style={{ alignItems: "flex-start", gap: "calc(var(--ui-spacing) * 3)" }}
                  >
                    <SearchableMenu
                      portalContainer={dialogRef}
                      positioning={{ strategy: "fixed", hideWhenDetached: true }}
                      trigger={<Button variant="outline">Select workspace</Button>}
                      items={branchItems}
                      searchPlaceholder="Search workspaces..."
                      emptyState={
                        <Menu.Item value="empty" asChild>
                          <ListRow
                            asChild
                            variant="full-width"
                            label="No workspaces found"
                            icon={<Icon as={GitBranch} boxSize="16px" />}
                            disabled
                          />
                        </Menu.Item>
                      }
                    />
                    <SelectionInput
                      id="base"
                      name="Base branch"
                      description="Choose the branch without leaving the command dialog."
                      defaultValue={branch}
                      options={branchItems.map((item) => ({ id: item.id, name: item.label }))}
                      onChange={(_, value) => setBranch(value as string)}
                    />
                    <SelectionInput
                      id="tags"
                      name="Tags"
                      description="Search or add a custom tag while retaining the dialog."
                      multiSelect
                      searchable
                      allowCustomValues
                      defaultValue={tags}
                      options={[{ id: "known", name: "Known tag" }]}
                      onChange={(_, value) => setTags(value as string[])}
                    />
                    <Button onClick={() => setConfirming(true)}>Review workspace</Button>
                    <Dialog.Root open={confirming} onOpenChange={({ open }) => setConfirming(open)}>
                      <Portal>
                        <Dialog.Backdrop />
                        <Dialog.Positioner>
                          <Dialog.Content maxW="sm">
                            <Dialog.Header>
                              <Dialog.Title>Review workspace</Dialog.Title>
                            </Dialog.Header>
                            <Dialog.Body>
                              <SelectionInput
                                id="review-base"
                                name="Review base branch"
                                description="A nested dialog owns its choices independently."
                                defaultValue={branch}
                                options={branchItems.map((item) => ({ id: item.id, name: item.label }))}
                                onChange={(_, value) => setBranch(value as string)}
                              />
                            </Dialog.Body>
                            <Dialog.Footer>
                              <Button onClick={() => setConfirming(false)}>Back to workspace</Button>
                            </Dialog.Footer>
                          </Dialog.Content>
                        </Dialog.Positioner>
                      </Portal>
                    </Dialog.Root>
                    <Button variant="primary">Create workspace</Button>
                  </div>
                </Dialog.Body>
              </form>
            </Dialog.Content>
          </Dialog.Positioner>
        </Portal>
      </Dialog.Root>
    );
  },
};
