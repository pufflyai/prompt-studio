import type { CanvasMeta } from "@pstdio/canvas";
import { Breadcrumb, Header, ScopedPopover as Popover, Portal, Tooltip, TreeList } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Input as SdkInput } from "@ui-sdk/react/input";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { Textarea as SdkTextarea } from "@ui-sdk/react/textarea";
import { useRef, useState } from "react";
import { WorkbenchIcon } from "../../shell/shared/icon";

const paths = ["README.md", "src/index.ts", "src/app.tsx", "package.json"];
const initialCode = "export const ready = true;\n";

export default {
  title: "Proposals/PS-277 Workspace page tabs",
  description:
    "Exploration only. Workspace is a page with fixed Files/Changes tabs in a short menu header. No tab dragging, dropping or closing. Files opens left by default; Properties and Activity open right. Use Narrow in the frame controls to explore floating menus. Editor state survives switching tabs.",
  fullscreen: true,
  args: { narrow: false },
  controls: { narrow: { type: "boolean" } },
} satisfies CanvasMeta;

export const WorkspacePage = ({ narrow = false }: { narrow?: boolean }) => {
  const [tab, setTab] = useState("files");
  const [filesOpen, setFilesOpen] = useState(true);
  const [right, setRight] = useState<"properties" | "activity">();
  const [filter, setFilter] = useState("");
  const [branch, setBranch] = useState("workspace/menu-header");
  const [comment, setComment] = useState("");
  const [selected, setSelected] = useState("src/index.ts");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draft = drafts[selected] ?? (selected.endsWith(".md") ? "# Workspace notes\n" : initialCode);
  const bounds = useRef<HTMLDivElement>(null);
  const tree = (
    <TreeList
      activeNodeId={selected}
      sections={[
        {
          id: "files",
          nodes: paths
            .filter((path) => path.includes(filter))
            .map((path) => ({
              id: path,
              label: path,
              icon: <WorkbenchIcon name={path.endsWith(".md") ? "FileText" : "FileCode"} />,
              isNavigable: true,
              rowVariant: "file" as const,
            })),
        },
      ]}
      onNavigate={({ nodeId }) => {
        setSelected(nodeId);
        setTab("files");
      }}
    />
  );
  const properties = right === "properties";
  const details = (
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)", padding: "var(--pstdio-space-lg)" }}>
      <SdkInput
        data-size="xs"
        aria-label={properties ? "Branch" : "Activity comment"}
        value={properties ? branch : comment}
        placeholder={properties ? undefined : "Leave a comment…"}
        onChange={(event) => (properties ? setBranch(event.target.value) : setComment(event.target.value))}
      />
      <p className="dashboard-label-caption" style={{ color: "var(--ui-muted-foreground)" }}>
        {properties ? "Base: main" : "You updated src/index.ts · 2 minutes ago"}
      </p>
    </div>
  );
  return (
    <div
      className="dashboard-stack"
      style={{
        gap: 0,
        height: "100%",
        maxWidth: narrow ? "var(--pstdio-space-2xl)" : undefined,
        marginInline: "auto",
        width: "100%",
        backgroundColor: "var(--ui-background)",
        minHeight: 0,
      }}
    >
      <Header borderBottomWidth="1px" borderColor="border.subtle">
        <Breadcrumb items={[{ title: "Workspaces" }, { title: "WS-310 · Menu header" }]} />
      </Header>
      <Tabs
        value={tab}
        onValueChange={(value) => value !== null && setTab(value)}
        style={{ flex: "1", minHeight: 0, display: "flex", flexDirection: "column" }}
      >
        <Header
          variant="narrow"
          aria-label="Workspace menu header"
          borderBottomWidth="1px"
          borderColor="border.subtle"
          flexShrink="0"
        >
          <TabsList aria-label="Workspace views">
            <TabsTab value="files">
              <WorkbenchIcon name="Files" />
              Files
            </TabsTab>
            <TabsTab value="changes">
              <WorkbenchIcon name="FileDiff" />
              Changes
            </TabsTab>
          </TabsList>
          <div style={{ flex: "1" }} />
          <SdkInput
            data-size="xs"
            placeholder="Search files…"
            aria-label="Search files"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            style={{
              width: narrow ? "calc(var(--ui-spacing) * 24)" : "calc(var(--ui-spacing) * 40)",
              minWidth: "calc(var(--ui-spacing) * 16)",
            }}
          />
          <div className="dashboard-row" style={{ gap: "var(--pstdio-space-xs)" }}>
            {(["files", "properties", "activity"] as const).map((kind) => {
              const label = { files: "Files", properties: "Properties", activity: "Activity" }[kind];
              const open = kind === "files" ? filesOpen : right === kind;
              return (
                <Tooltip key={kind} content={label}>
                  <SdkButton
                    data-size="xs"
                    data-variant="ghost"
                    aria-label={label}
                    aria-expanded={open}
                    onClick={() => (kind === "files" ? setFilesOpen(!filesOpen) : setRight(open ? undefined : kind))}
                  >
                    <WorkbenchIcon
                      name={{ files: "Files", properties: "SlidersHorizontal", activity: "TextPen" }[kind]}
                    />
                  </SdkButton>
                </Tooltip>
              );
            })}
          </div>
        </Header>
        <div ref={bounds} style={{ display: "flex", flex: "1", minHeight: 0, minWidth: 0, position: "relative" }}>
          {!narrow && filesOpen ? (
            <div
              style={{
                width: "var(--pstdio-space-xs)",
                flexShrink: "0",
                borderRightWidth: "1px",
                borderRightStyle: "solid",
                borderColor: "var(--pstdio-border-subtle)",
                overflow: "auto",
              }}
            >
              {tree}
            </div>
          ) : null}
          <div style={{ flex: "1", minWidth: 0, minHeight: 0, overflow: "hidden" }}>
            <TabsPanel value="files" keepMounted style={{ height: "100%", padding: 0 }}>
              <div className="dashboard-stack" style={{ gap: 0, height: "100%", minHeight: 0 }}>
                <p
                  className="dashboard-label-caption"
                  style={{
                    color: "var(--ui-muted-foreground)",
                    paddingInline: "var(--pstdio-space-xl)",
                    paddingBlock: "var(--pstdio-space-md)",
                  }}
                >
                  {selected}
                </p>
                <div style={{ flex: "1", minHeight: 0 }}>
                  <SdkTextarea
                    aria-label="File draft"
                    value={draft}
                    onChange={(event) => setDrafts({ ...drafts, [selected]: event.target.value })}
                    style={{
                      height: "100%",
                      resize: "none",
                      borderWidth: "0",
                      borderStyle: "solid",
                      borderRadius: "0",
                      fontFamily: "var(--pstdio-font-interface)",
                      fontSize: "var(--pstdio-font-small)",
                      padding: "var(--pstdio-space-xl)",
                    }}
                  />
                </div>
              </div>
            </TabsPanel>
            <TabsPanel value="changes" keepMounted style={{ height: "100%", padding: 0 }}>
              <div
                className="dashboard-stack"
                style={{ gap: "var(--pstdio-space-lg)", padding: "var(--pstdio-space-xl)" }}
              >
                <pre
                  style={{
                    fontFamily: "var(--pstdio-font-interface)",
                    fontSize: "var(--pstdio-font-small)",
                    color: "var(--pstdio-fg-error)",
                  }}
                >
                  - export const ready = false;
                </pre>
                <pre
                  style={{
                    fontFamily: "var(--pstdio-font-interface)",
                    fontSize: "var(--pstdio-font-small)",
                    color: "var(--pstdio-fg-success)",
                    whiteSpace: "pre-wrap",
                  }}
                >
                  + {drafts["src/index.ts"] ?? initialCode}
                </pre>
              </div>
            </TabsPanel>
          </div>
          {!narrow && right ? (
            <div
              style={{
                width: "var(--pstdio-space-xs)",
                flexShrink: "0",
                borderLeftWidth: "1px",
                borderLeftStyle: "solid",
                borderColor: "var(--pstdio-border-subtle)",
                overflow: "auto",
              }}
            >
              {details}
            </div>
          ) : null}
          {narrow
            ? (["left", "right"] as const).map((side) => (
                <Popover.Root
                  key={side}
                  open={side === "left" ? filesOpen : Boolean(right)}
                  onOpenChange={({ open }) => (side === "left" ? setFilesOpen(open) : !open && setRight(undefined))}
                  closeOnInteractOutside={false}
                  positioning={{
                    placement: side === "left" ? "bottom-start" : "bottom-end",
                    getAnchorRect: () => {
                      const rect = bounds.current?.getBoundingClientRect();
                      return rect ? { x: rect.x, y: rect.y, width: rect.width, height: 0 } : null;
                    },
                    offset: { mainAxis: 0 },
                    flip: false,
                    slide: false,
                    overflowPadding: 0,
                  }}
                >
                  <Portal>
                    <Popover.Positioner>
                      <Popover.Content
                        aria-label={side === "left" ? "Files menu" : `${right} menu`}
                        w="2xs"
                        p="0"
                        maxH="var(--available-height)"
                        overflow="auto"
                      >
                        {side === "left" ? tree : details}
                      </Popover.Content>
                    </Popover.Positioner>
                  </Portal>
                </Popover.Root>
              ))
            : null}
        </div>
      </Tabs>
    </div>
  );
};
