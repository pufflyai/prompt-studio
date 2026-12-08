/** @jsxImportSource @emotion/react */
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIcon,
  ComboboxLabel,
  ComboboxList,
  ComboboxTrigger,
  IconButtonTooltip,
  Menu,
  MenuContent,
  MenuContextTrigger,
  MenuItem,
  MenuItemIcon,
  MenuSeparator,
  MenuTrigger,
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@pstdio/ui-core/components";
import { Archive, ChevronDown, Copy, FileText, GitBranch, LockKeyhole, Pencil, Search, Trash2 } from "lucide-react";
import { useState } from "react";
import { GallerySection, row, Sample, shortcutButton, stack, well } from "./layout";

const branches = ["main", "feature/ui-core", "fix/theme-contrast", "release/locked"];

const DeletePrompt = () => {
  const [removed, setRemoved] = useState(false);
  return (
    <AlertDialog>
      <AlertDialogTrigger data-variant="destructive" disabled={removed}>
        <Trash2 aria-hidden="true" /> Delete draft
      </AlertDialogTrigger>
      <AlertDialogContent css={stack}>
        <AlertDialogTitle>Delete the draft?</AlertDialogTitle>
        <AlertDialogDescription>The draft will be removed from this preview.</AlertDialogDescription>
        <div css={row}>
          <AlertDialogClose>Cancel</AlertDialogClose>
          <AlertDialogClose data-variant="destructive" onClick={() => setRemoved(true)}>
            Delete
          </AlertDialogClose>
        </div>
      </AlertDialogContent>
      <p role="status">{removed ? "Draft deleted." : ""}</p>
    </AlertDialog>
  );
};

export const Overlays = () => {
  const [action, setAction] = useState("");
  return (
    <GallerySection title="Overlays & menus">
      <Sample title="Tooltip & shortcut">
        <Tooltip>
          <TooltipTrigger css={shortcutButton}>
            <span css={row}>
              <Search aria-hidden="true" data-pstdio-icon="base" /> Search
            </span>{" "}
            <kbd>⌘ K</kbd>
          </TooltipTrigger>
          <TooltipContent>Search commands and resources</TooltipContent>
        </Tooltip>
      </Sample>
      <Sample title="Searchable menu">
        <Combobox defaultValue="main">
          <ComboboxLabel>Branch</ComboboxLabel>
          <div css={{ minInlineSize: 0 }}>
            <ComboboxInput placeholder="Find a branch" />
            <IconButtonTooltip label="Show branches">
              <ComboboxTrigger
                css={{
                  display: "grid",
                  placeItems: "center",
                  padding: 0,
                  color: "var(--ui-muted-foreground)",
                  "&[data-open] > svg": { rotate: "180deg" },
                }}
              >
                <ChevronDown aria-hidden="true" />
              </ComboboxTrigger>
            </IconButtonTooltip>
          </div>
          <ComboboxContent>
            <ComboboxList>
              {branches.map((branch) => (
                <ComboboxItem key={branch} value={branch} label={branch} disabled={branch === "release/locked"}>
                  <ComboboxItemIcon>
                    {branch === "release/locked" ? (
                      <LockKeyhole aria-hidden="true" />
                    ) : (
                      <GitBranch aria-hidden="true" />
                    )}
                  </ComboboxItemIcon>
                  {branch}
                </ComboboxItem>
              ))}
            </ComboboxList>
            <ComboboxEmpty>No branches match.</ComboboxEmpty>
          </ComboboxContent>
        </Combobox>
      </Sample>
      <Sample title="Dropdown menu">
        <Menu>
          <MenuTrigger>Actions</MenuTrigger>
          <MenuContent>
            <MenuItem value="duplicate" onSelect={() => setAction("Duplicated preview.")}>
              <MenuItemIcon>
                <Copy aria-hidden="true" />
              </MenuItemIcon>
              Duplicate
            </MenuItem>
            <MenuItem value="rename" onSelect={() => setAction("Rename selected.")}>
              <MenuItemIcon>
                <Pencil aria-hidden="true" />
              </MenuItemIcon>
              Rename
            </MenuItem>
            <MenuSeparator />
            <MenuItem value="archive" destructive onSelect={() => setAction("Archived preview.")}>
              <MenuItemIcon>
                <Archive aria-hidden="true" />
              </MenuItemIcon>
              Archive
            </MenuItem>
            <MenuItem value="locked" disabled>
              <MenuItemIcon>
                <LockKeyhole aria-hidden="true" />
              </MenuItemIcon>{" "}
              Locked item
            </MenuItem>
          </MenuContent>
        </Menu>
        <p role="status">{action}</p>
      </Sample>
      <Sample title="Popover">
        <Popover>
          <PopoverTrigger>Release status</PopoverTrigger>
          <PopoverContent css={stack}>
            <PopoverTitle>Ready to review</PopoverTitle>
            <PopoverDescription>Four checks passed on the package candidate.</PopoverDescription>
            <PopoverClose>Dismiss</PopoverClose>
          </PopoverContent>
        </Popover>
      </Sample>
      <Sample title="Context menu">
        <Menu>
          <MenuContextTrigger css={[well, row]} tabIndex={0}>
            <FileText data-pstdio-icon="base" aria-hidden="true" /> Right-click release-notes.md
          </MenuContextTrigger>
          <MenuContent>
            <MenuItem value="open" onSelect={() => setAction("Opened release-notes.md.")}>
              <MenuItemIcon>
                <FileText aria-hidden="true" />
              </MenuItemIcon>
              Open
            </MenuItem>
            <MenuItem value="copy" onSelect={() => setAction("Path copied in preview.")}>
              <MenuItemIcon>
                <Copy aria-hidden="true" />
              </MenuItemIcon>
              Copy path
            </MenuItem>
          </MenuContent>
        </Menu>
      </Sample>
      <Sample title="Dialog">
        <DeletePrompt />
      </Sample>
    </GallerySection>
  );
};
