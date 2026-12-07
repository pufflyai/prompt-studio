import { Badge, Button, Icon } from "@chakra-ui/react";
import { MoreHorizontal, PlayIcon, Settings, ShieldCheck, Sparkles } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { ListRow } from "@/components/list-row/list-row";
import { InfoCard } from "@/components/primitives/info-card";
import { createCanvasExampleNavigator } from "@/docs/canvas-example-navigator";
import { ScopedMenu as Menu } from "@/utils/scoped-overlays";

type StoryFn = () => ReactNode;
type InfoCardArgs = ComponentProps<typeof InfoCard>;
const meta = {
  title: "UI V1/Design system/Components/Data display/Info card",
  component: InfoCard,
  decorators: [
    (Story: StoryFn) => (
      <div style={{ padding: "var(--pstdio-space-lg)", background: "var(--ui-background)" }}>
        <Story />
      </div>
    ),
  ],
  args: {
    title: "Fraud review pipeline",
    description: "Checks incoming claims against historical activity for anomalies.",
    infoItems: [
      { label: "Created", value: "Sep 18, 2024" },
      { label: "Updated", value: "Oct 2, 2024" },
    ],
  },
};
export default {
  title: "UI V1/Design system/Components/Data display/Info card",
  fullscreen: true,
};
const Default = {
  id: "components-data-display-info-card--default",
  render: (args: InfoCardArgs) => (
    <div style={{ maxWidth: "520px" }}>
      <InfoCard {...args} />
    </div>
  ),
};
const WithActions = {
  id: "components-data-display-info-card--with-actions",
  render: (args: InfoCardArgs) => {
    const actions = [
      <Button key="run" size="md" variant="primary">
        <div className="pstdio-row" style={{ gap: "2px" }}>
          <Icon as={PlayIcon} boxSize="18px" />
          <p>Run</p>
        </div>
      </Button>,
      <Menu.Root key="options">
        <Menu.Trigger asChild>
          <Button size="md" variant="outline" aria-label="Options menu">
            <Icon as={MoreHorizontal} boxSize="18px" />
          </Button>
        </Menu.Trigger>
        <Menu.Positioner>
          <Menu.Content minW="240px" bg="bg">
            <Menu.Item value="favorite" asChild>
              <ListRow
                asChild
                variant="full-width"
                label="Feature pipeline"
                description="Pin to overview"
                icon={<Icon as={Sparkles} boxSize="16px" />}
              />
            </Menu.Item>
            <Menu.Item value="restrict" asChild>
              <ListRow
                asChild
                variant="full-width"
                label="Restrict access"
                description="Limit to admins"
                icon={<Icon as={ShieldCheck} boxSize="16px" />}
              />
            </Menu.Item>
            <Menu.Separator />
            <Menu.Item value="settings" asChild>
              <ListRow
                asChild
                variant="full-width"
                label="Pipeline settings"
                description="Configure inputs and outputs"
                icon={<Icon as={Settings} boxSize="16px" />}
              />
            </Menu.Item>
          </Menu.Content>
        </Menu.Positioner>
      </Menu.Root>,
    ];
    return (
      <div style={{ maxWidth: "520px" }}>
        <InfoCard {...args} actions={actions} />
      </div>
    );
  },
};
const WithBadge = {
  id: "components-data-display-info-card--with-badge",
  args: {
    badge: (
      <Badge size="lg" variant="subtle" colorPalette="blue">
        Pipeline
      </Badge>
    ),
  },
  render: (args: InfoCardArgs) => (
    <div style={{ maxWidth: "520px" }}>
      <InfoCard {...args} />
    </div>
  ),
};
const LongCopy = {
  id: "components-data-display-info-card--long-copy",
  args: {
    title: "Northwind Traders Q4 validation",
    description:
      "Monthly invoice and credit memo validation set with regional edge cases, multi-currency rounding, and fallback parsing rules.",
    infoItems: [
      { label: "Rows", value: "1,248" },
      { label: "Coverage", value: "85%" },
    ],
  },
  render: (args: InfoCardArgs) => (
    <div style={{ maxWidth: "520px" }}>
      <InfoCard {...args} />
    </div>
  ),
};

const Examples = createCanvasExampleNavigator(meta, { Default, WithActions, WithBadge, LongCopy });
const ExamplePage = { name: "Explore", render: () => <Examples /> };

export { ExamplePage as Default };
