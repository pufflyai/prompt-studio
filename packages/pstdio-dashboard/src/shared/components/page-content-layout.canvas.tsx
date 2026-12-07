import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { PageContentLayout } from "./page-content-layout";
export default {
  title: "UI V1/Product/Workbench/Page content layout",
  description: "Headers stay outside the scrolling body; nested pages use the workbench parent breadcrumb.",
};
const Content = () =>
  Array.from({ length: 30 }, (_, index) => (
    <p key={index} style={{ padding: "var(--pstdio-space-2xl)" }}>
      Extension content {index + 1}
    </p>
  ));
export const FixedHeader = () => (
  <div style={{ height: "calc(var(--ui-spacing) * 96)" }}>
    <PageContentLayout
      header={
        <p className="dashboard-label-heading" style={{ padding: "var(--pstdio-space-2xl)", fontWeight: 600 }}>
          Extensions
        </p>
      }
    >
      <Content />
    </PageContentLayout>
  </div>
);
export const NestedExtension = () => (
  <div style={{ height: "calc(var(--ui-spacing) * 96)" }}>
    <Tabs defaultValue="contributions" style={{ height: "100%", minHeight: 0 }}>
      <PageContentLayout
        header={
          <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)" }}>
            <div className="dashboard-stack" style={{ gap: "var(--ui-spacing)", padding: "var(--pstdio-space-2xl)" }}>
              <p className="dashboard-label-small">Extensions / Example extension</p>
              <p className="dashboard-label-heading" style={{ fontWeight: 600 }}>
                Example extension
              </p>
              <p className="dashboard-label-caption">acme.example</p>
            </div>
            <TabsList>
              <TabsTab value="settings">Settings</TabsTab>
              <TabsTab value="contributions">Contributions</TabsTab>
            </TabsList>
          </div>
        }
      >
        <TabsPanel value="settings" keepMounted>
          <p style={{ padding: "var(--pstdio-space-2xl)" }}>Extension settings</p>
        </TabsPanel>
        <TabsPanel value="contributions" keepMounted>
          <Content />
        </TabsPanel>
      </PageContentLayout>
    </Tabs>
  </div>
);
