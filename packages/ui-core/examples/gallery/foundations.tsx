/** @jsxImportSource @emotion/react */
import { css, keyframes } from "@emotion/react";
import {
  Avatar,
  AvatarFallback,
  Button,
  IconButton,
  IconButtonTooltip,
  Label,
  Radio,
  RadioGroup,
  RadioIndicator,
  Tabs,
  TabsList,
  TabsPanel,
  TabsTab,
  Toolbar,
  ToolbarButton,
  ToolbarGroup,
} from "@pstdio/ui-core/components";
import {
  ChevronDown,
  Clock,
  Download,
  FileText,
  FileX,
  GitBranch,
  LoaderCircle,
  MessageSquare,
  Plus,
  Settings,
  Trash2,
  UserRound,
  Users,
} from "lucide-react";
import { ClosableTabsExample } from "./closable-tabs";
import { Feedback } from "./feedback";
import { Check, Choice, NotesField, NumericExample, SliderExample, SwitchField, TextField } from "./fields";
import { Badge, GallerySection, muted, row, Sample, shortcutButton, stack } from "./layout";
import { Navigation } from "./navigation";
import { TruncatedTabs } from "./overflow-navigation";
import { Overlays } from "./overlays";
import { ReorderableTabsExample } from "./reorderable-tabs";

const sizes = [
  ["2XS", "2xs", "var(--pstdio-control-height-xs)"],
  ["XS", "xs", "var(--pstdio-control-height-compact)"],
  ["SM", "sm", "var(--pstdio-control-height)"],
  ["MD", "md", "var(--pstdio-control-height-lg)"],
  ["LG", "lg", "var(--pstdio-row-height)"],
] as const;
const spin = keyframes({ to: { rotate: "1turn" } });
const pendingAction = css({
  display: "inline-grid",
  justifySelf: "start",
  "& > [data-show]": {
    gridArea: "1 / 1",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "var(--pstdio-space-xs)",
  },
  '&:not([data-pending]) [data-show="pending"], &[data-pending] [data-show="idle"]': {
    visibility: "hidden",
  },
  "@media (prefers-reduced-motion: no-preference)": {
    "&[data-pending] svg": { animation: `${spin} 800ms linear infinite` },
  },
});
const Actions = () => (
  <GallerySection title="Buttons & actions">
    <Sample title="Variants">
      <div css={row}>
        <Button data-variant="solid">Primary</Button>
        <Button data-variant="destructive">Destructive</Button>
        <Button>Outline</Button>
        <Button data-variant="ghost">Ghost</Button>
        <Button data-variant="subtle">Subtle</Button>
      </div>
    </Sample>
    <Sample title="Sizes">
      <div css={row}>
        {sizes.map(([size, , height]) => (
          <Button key={size} data-variant="solid" css={[{ blockSize: height }, size === "XS" && shortcutButton]}>
            {size}
            {size === "XS" && <kbd>⌘ K</kbd>}
          </Button>
        ))}
      </div>
    </Sample>
    <Sample title="Loading">
      <Button
        data-variant="solid"
        pendingAnnouncement="Saving draft"
        css={pendingAction}
        onClick={() => new Promise<void>((done) => setTimeout(done, 1800))}
      >
        <span data-show="idle">Save draft</span>
        <span data-show="pending">
          <LoaderCircle aria-hidden="true" />
          Saving…
        </span>
      </Button>
    </Sample>
    <Sample title="States">
      <div css={row}>
        <Button disabled>
          <Settings aria-hidden="true" /> Disabled
        </Button>
        <Button>
          <Download aria-hidden="true" /> Export
        </Button>
        <Button data-variant="destructive">
          <Trash2 aria-hidden="true" /> Delete
        </Button>
      </div>
    </Sample>
    <Sample title="Icon buttons">
      <div css={row}>
        <IconButton data-variant="solid" aria-label="Add item">
          <Plus aria-hidden="true" />
        </IconButton>
        <IconButton aria-label="Settings">
          <Settings aria-hidden="true" />
        </IconButton>
        <IconButton data-variant="destructive" aria-label="Delete">
          <Trash2 aria-hidden="true" />
        </IconButton>
      </div>
    </Sample>
    <Sample title="Groups">
      <Toolbar
        aria-label="Draft actions"
        css={{ justifySelf: "start", gap: "var(--pstdio-space-md)", padding: 0, border: 0, background: "transparent" }}
      >
        <ToolbarGroup data-joined>
          <ToolbarButton data-variant="solid">Save</ToolbarButton>
          <ToolbarButton>Cancel</ToolbarButton>
        </ToolbarGroup>
        <ToolbarGroup data-joined>
          <ToolbarButton>Filter</ToolbarButton>
          <IconButtonTooltip label="Filter options">
            <ToolbarButton>
              <ChevronDown data-pstdio-icon="base" aria-hidden="true" />
            </ToolbarButton>
          </IconButtonTooltip>
        </ToolbarGroup>
      </Toolbar>
    </Sample>
  </GallerySection>
);

const Inputs = () => (
  <GallerySection title="Inputs & form controls">
    <Sample title="Toggles">
      <Check label="Enable project template" enabled />
      <SwitchField label="Enable notifications" enabled />
    </Sample>
    <Sample title="Radio group">
      <RadioGroup aria-label="Language" defaultValue="TypeScript" css={stack}>
        {["TypeScript", "Python", "Go"].map((language) => (
          <Label key={language} css={row}>
            <Radio value={language}>
              <RadioIndicator />
            </Radio>
            {language}
          </Label>
        ))}
      </RadioGroup>
    </Sample>
    <Sample title="Slider">
      <SliderExample label="Opacity" initial={40} />
    </Sample>
    <Sample title="Text inputs">
      {sizes.map(([size, density]) => (
        <div key={size} data-pstdio-density={density}>
          <TextField label={`${size} input`} />
        </div>
      ))}
      <NotesField label="Notes" />
    </Sample>
    <Sample title="Number input">
      {sizes.map(([size, density]) => (
        <NumericExample key={size} label={`${size} number`} density={density} />
      ))}
    </Sample>
    <Sample title="Select">
      <Choice label="File type" values={["All files", "Documents", "Images"]} />
    </Sample>
  </GallerySection>
);

const Identity = () => (
  <GallerySection title="Tabs & identity">
    <Sample title="Subtle tabs">
      <Tabs defaultValue="activity">
        <TabsList aria-label="Project views">
          <TabsTab value="activity">
            <Clock aria-hidden="true" />
            Activity
          </TabsTab>
          <TabsTab value="comments">
            <MessageSquare aria-hidden="true" />
            Comments
          </TabsTab>
          <TabsTab value="people" disabled>
            <Users aria-hidden="true" />
            People
          </TabsTab>
        </TabsList>
        <TabsPanel value="activity">Three runs are waiting for review.</TabsPanel>
        <TabsPanel value="comments">Latest handoff notes and replies.</TabsPanel>
        <TabsPanel value="people">Managed by workspace policy</TabsPanel>
      </Tabs>
    </Sample>
    <Sample title="Tab sizes">
      {(["xs", "sm", "md"] as const).map((size) => (
        <Tabs key={size} defaultValue="general">
          <TabsList aria-label={`${size.toUpperCase()} tabs`} data-size={size}>
            <TabsTab value="general">
              <UserRound aria-hidden="true" />
              Details
            </TabsTab>
            <TabsTab value="review">
              <Settings aria-hidden="true" />
              Settings
            </TabsTab>
          </TabsList>
          <TabsPanel value="general" />
          <TabsPanel value="review">Review settings</TabsPanel>
        </Tabs>
      ))}
    </Sample>
    <ClosableTabsExample />
    <TruncatedTabs />
    <ReorderableTabsExample />
    <Sample title="Avatars">
      {[
        ["Jordan Lee", "JL", "Reviewer · Online"],
        ["System Agent", "SA", "Automation · Away"],
        ["Mira Patel", "MP", "Offline"],
      ].map(([name, initials, status]) => (
        <div key={name} css={row}>
          <Avatar aria-label={name}>
            <AvatarFallback>{initials}</AvatarFallback>
          </Avatar>
          <div>
            <strong>{name}</strong>
            <p css={muted}>{status}</p>
          </div>
        </div>
      ))}
    </Sample>
  </GallerySection>
);

const Badges = () => (
  <GallerySection title="Badges & resources">
    <Sample title="Badges">
      <div css={row}>
        <Badge>Default</Badge>
        <Badge tone="primary">Running</Badge>
        <Badge tone="solid">Ready</Badge>
        <Badge tone="error">Blocked</Badge>
        <Badge tone="outline">Review</Badge>
        <Badge>12</Badge>
      </div>
    </Sample>
    <Sample title="Resource badges">
      <Badge>
        <FileText aria-hidden="true" /> analysis/report.md
      </Badge>
      <Badge tone="error">
        <FileX aria-hidden="true" /> Missing: resource.md
      </Badge>
    </Sample>
    <Sample title="Workspace badge">
      <Badge>
        <GitBranch aria-hidden="true" /> A1 · Worktree
      </Badge>
    </Sample>
    <Sample title="Labels">
      <div css={row}>
        <Badge shape="pill" tone="solid">
          Ready
        </Badge>
        <Badge shape="pill" tone="primary">
          In review
        </Badge>
        <Badge shape="pill" tone="error">
          Blocked
        </Badge>
        <Badge shape="circle">A</Badge>
        <Badge shape="circle" tone="solid">
          7
        </Badge>
      </div>
    </Sample>
  </GallerySection>
);

export const Foundations = () => (
  <div css={stack}>
    <Actions />
    <Inputs />
    <Identity />
    <Feedback />
    <Badges />
    <Overlays />
    <Navigation />
  </div>
);
