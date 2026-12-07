import { Button, Icon, IconButton, Input, Tabs, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Minus, MoreHorizontal, Plus, SquareArrowOutUpRight } from "lucide-react";
import type { ReactNode } from "react";
import { Header, type HeaderVariant } from "@/components/layout/header";
import { PANEL_HEADER_CONTROL_SIZE, PANEL_HEADER_TAB_SIZE } from "@/components/layout/panel-header.constants";

const meta = {
  title: "UI V1/Design system/Components/Navigation/Header",
  component: Header,
  decorators: [
    (Story: () => ReactNode) => (
      <div style={{ padding: "var(--pstdio-space-lg)", background: "var(--ui-background)" }}>
        <Story />
      </div>
    ),
  ],
} satisfies CanvasMeta<typeof Header>;
export default meta;
type Story = CanvasFrame<typeof meta>;
const variants: HeaderVariant[] = ["main", "narrow", "input"];
export const Variants: Story = {
  id: "components-navigation-header--variants",
  render: () => (
    <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xl)" }}>
      {variants.map((variant) => (
        <Header key={variant} variant={variant} background="bg.muted">
          {variant === "input" ? (
            <Input placeholder="Search tickets" size="sm" />
          ) : (
            <>
              <Text textStyle={variant === "narrow" ? "label/S/medium" : "label/M/medium"}>{variant}</Text>
              <div
                className="pstdio-stack"
                style={{ flexDirection: "row", gap: "var(--pstdio-space-md)", marginInlineStart: "auto" }}
              >
                <Button size={variant === "narrow" ? "xs" : "sm"} variant="ghost">
                  Action
                </Button>
                <IconButton size={variant === "narrow" ? "xs" : "sm"} variant="ghost" aria-label="More actions">
                  <Icon as={MoreHorizontal} boxSize="16px" />
                </IconButton>
              </div>
            </>
          )}
        </Header>
      ))}
    </div>
  ),
};
export const SearchInput: Story = {
  id: "components-navigation-header--search-input",
  render: () => (
    <Header variant="input" background="bg.muted">
      <Input placeholder="Filter results" size="sm" />
    </Header>
  ),
};
export const PanelControls: Story = {
  id: "components-navigation-header--panel-controls",
  render: () => (
    <Header variant="narrow" background="bg.muted">
      <Tabs.Root defaultValue="workspaces" size={PANEL_HEADER_TAB_SIZE} variant="subtle">
        <Tabs.List>
          <Tabs.Trigger value="workspaces">Workspaces</Tabs.Trigger>
          <IconButton size={PANEL_HEADER_CONTROL_SIZE} variant="ghost" aria-label="Add panel">
            <Icon as={Plus} boxSize="14px" />
          </IconButton>
        </Tabs.List>
      </Tabs.Root>
      <IconButton size={PANEL_HEADER_CONTROL_SIZE} variant="ghost" aria-label="Attach panel">
        <Icon as={SquareArrowOutUpRight} boxSize="14px" />
      </IconButton>
      <IconButton size={PANEL_HEADER_CONTROL_SIZE} variant="ghost" aria-label="Minimize panel">
        <Icon as={Minus} boxSize="14px" />
      </IconButton>
    </Header>
  ),
};
