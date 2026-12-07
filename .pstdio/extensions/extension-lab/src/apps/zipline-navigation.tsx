import { Box, Button, IconButton, Text } from "@chakra-ui/react";
import { ExampleIcon } from "../icon";

const workspaceItems = [
  { icon: "Inbox", label: "Inbox", count: "4" },
  { icon: "ListTodo", label: "My issues", count: "7" },
  { icon: "Layers", label: "Projects", count: "3" },
];

const railItems = [
  { label: "Workspace", icon: "PanelLeft" },
  { label: "Search", icon: "Search" },
  { label: "Create issue", icon: "Plus" },
  { label: "Notifications", icon: "Bell" },
];

export const ZiplineRail = () => (
  <div
    style={{
      display: "flex",
      flexDirection: "column",
      gap: "var(--pstdio-space-md, 0.5rem)",
      height: "100%",
      paddingBlock: "var(--pstdio-space-lg)",
      alignItems: "center",
      justifyContent: "space-between",
    }}
  >
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "var(--pstdio-space-lg)" }}>
      <Box boxSize="9" borderRadius="md" bg="bg.accent-primary.default" display="grid" placeItems="center">
        <ExampleIcon name="Zap" color="fg.button.primary.default" />
      </Box>
      {railItems.map((item, index) => (
        <IconButton
          key={item.label}
          aria-label={item.label}
          disabled={index !== 0}
          size="sm"
          variant={index === 0 ? "subtle" : "ghost"}
        >
          <ExampleIcon name={item.icon} />
        </IconButton>
      ))}
    </div>
    <div
      style={{
        width: "calc(var(--ui-spacing) * 8)",
        height: "calc(var(--ui-spacing) * 8)",
        borderRadius: "9999px",
        backgroundColor: "var(--ui-muted)",
        display: "grid",
        placeItems: "center",
      }}
    >
      <Text textStyle="paragraph/XS/semibold">MC</Text>
    </div>
  </div>
);

export const WorkspaceNav = () => (
  <div
    style={{
      display: "flex",
      flexDirection: "column",
      height: "100%",
      padding: "var(--pstdio-space-lg)",
      gap: "var(--pstdio-space-2xl)",
    }}
  >
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: "var(--pstdio-space-md, 0.5rem)",
        paddingInline: "var(--pstdio-space-lg)",
        paddingBlock: "var(--pstdio-space-md)",
        justifyContent: "space-between",
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 0 }}>
        <Text textStyle="paragraph/S/semibold">Northstar</Text>
        <Text color="fg.muted" textStyle="paragraph/XS/regular">
          Product workspace
        </Text>
      </div>
      <ExampleIcon name="ChevronsUpDown" color="fg.muted" size={13} />
    </div>
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xs)" }}>
      <Text px="sm" textStyle="label/XS" color="fg.muted">
        WORKSPACE
      </Text>
      {workspaceItems.map((item, index) => (
        <Button
          disabled={index !== 1}
          key={item.label}
          variant={index === 1 ? "subtle" : "ghost"}
          size="sm"
          justifyContent="flex-start"
        >
          <ExampleIcon name={item.icon} />
          {item.label}
          <Text ms="auto" color="fg.muted" textStyle="paragraph/XS/regular">
            {item.count}
          </Text>
        </Button>
      ))}
    </div>
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xs)" }}>
      <Text px="sm" textStyle="label/XS" color="fg.muted">
        TEAMS
      </Text>
      {["Product", "Platform", "Design", "Growth"].map((team) => (
        <Button disabled key={team} variant="ghost" size="sm" justifyContent="flex-start">
          <Box boxSize="3" borderRadius="sm" bg="bg.accent-primary.default" />
          {team}
        </Button>
      ))}
    </div>
    <Button disabled mt="auto" variant="ghost" size="sm" justifyContent="flex-start">
      <ExampleIcon name="Settings" />
      Workspace settings
    </Button>
  </div>
);
