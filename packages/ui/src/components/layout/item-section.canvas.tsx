import { Icon } from "@chakra-ui/react";
import { FileText, Folder, Settings, Star } from "lucide-react";
import type { ReactNode } from "react";
import { ItemSection } from "@/components/layout/item-section";
import { ListRow } from "@/components/list-row/list-row";
import { ScopedMenu as Menu } from "@/utils/scoped-overlays";

type StoryFn = () => ReactNode;
const meta = {
  title: "UI V1/Design system/Components/Layout/Item section",
  component: ItemSection,
  decorators: [
    (Story: StoryFn) => (
      <div style={{ padding: "var(--pstdio-space-2xl)", background: "var(--ui-background)", maxWidth: "300px" }}>
        <Story />
      </div>
    ),
  ],
};
export default meta;
interface SectionMenuItemProps {
  id: string;
  label: string;
  description?: string;
  icon?: ReactNode;
  disabled?: boolean;
}
const SectionMenuItem = (props: SectionMenuItemProps) => {
  const { id, label, description, icon, disabled } = props;
  return (
    <Menu.Item value={id} asChild>
      <ListRow asChild variant="full-width" label={label} description={description} icon={icon} disabled={disabled} />
    </Menu.Item>
  );
};
export const Default = {
  id: "components-layout-item-section--default",
  render: () => (
    <ItemSection title="Files">
      <Menu.Root>
        <div
          className="pstdio-stack"
          style={{ gap: 0, paddingLeft: "var(--pstdio-space-md)", paddingBlock: "var(--pstdio-space-md)" }}
        >
          <SectionMenuItem id="overview" label="Project Overview" icon={<Icon as={FileText} boxSize="16px" />} />
          <SectionMenuItem id="assets" label="Assets" icon={<Icon as={Folder} boxSize="16px" />} />
          <SectionMenuItem id="settings" label="Settings" icon={<Icon as={Settings} boxSize="16px" />} />
        </div>
      </Menu.Root>
    </ItemSection>
  ),
};
export const MultipleSections = {
  id: "components-layout-item-section--multiple-sections",
  render: () => (
    <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
      <ItemSection title="Favorites">
        <Menu.Root>
          <div
            className="pstdio-stack"
            style={{ gap: 0, paddingLeft: "var(--pstdio-space-md)", paddingBlock: "var(--pstdio-space-md)" }}
          >
            <SectionMenuItem id="dashboard" label="Main Dashboard" icon={<Icon as={Star} boxSize="16px" />} />
            <SectionMenuItem id="reports" label="Reports" icon={<Icon as={FileText} boxSize="16px" />} />
          </div>
        </Menu.Root>
      </ItemSection>
      <ItemSection title="Recent" defaultOpen={false}>
        <Menu.Root>
          <div
            className="pstdio-stack"
            style={{ gap: 0, paddingLeft: "var(--pstdio-space-md)", paddingBlock: "var(--pstdio-space-md)" }}
          >
            <SectionMenuItem id="alpha" label="Project Alpha" icon={<Icon as={Folder} boxSize="16px" />} />
            <SectionMenuItem id="beta" label="Project Beta" icon={<Icon as={Folder} boxSize="16px" />} />
          </div>
        </Menu.Root>
      </ItemSection>
    </div>
  ),
};
export const WithSecondaryLabels = {
  id: "components-layout-item-section--with-secondary-labels",
  render: () => (
    <ItemSection title="Members">
      <Menu.Root>
        <div
          className="pstdio-stack"
          style={{ gap: 0, paddingLeft: "var(--pstdio-space-md)", paddingBlock: "var(--pstdio-space-md)" }}
        >
          <SectionMenuItem id="john" label="John Doe" description="Admin" />
          <SectionMenuItem id="jane" label="Jane Smith" description="Editor" />
          <SectionMenuItem id="bob" label="Bob Wilson" description="Viewer" disabled />
        </div>
      </Menu.Root>
    </ItemSection>
  ),
};
