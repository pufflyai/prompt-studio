/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import { Breadcrumb, Button, Tabs, TabsList, TabsPanel, TabsTab, TruncatedLabel } from "@pstdio/ui-core/components";
import { FileText } from "lucide-react";
import { useState } from "react";
import { Sample } from "./layout";

const documents = [
  { id: "handoff", title: "Component migration handoff.md", body: "Review the Canvas before publishing the handoff." },
  {
    id: "checks",
    title: "UI accessibility checklist.md",
    body: "Check keyboard focus, contrast, and menu interactions.",
  },
];
const tabLabel = css({
  "&&": { minInlineSize: 0, maxInlineSize: "var(--pstdio-compact-preview-width)", justifyContent: "flex-start" },
  "& > svg": { flexShrink: 0 },
});

export const TruncatedTabs = () => (
  <Sample title="Tab ellipsis">
    <Tabs defaultValue={documents[0].id}>
      <TabsList aria-label="Documents with long names" data-size="md">
        {documents.map(({ id, title }) => (
          <TruncatedLabel
            key={id}
            render={<TabsTab value={id} css={tabLabel} />}
            label={title}
            start={<FileText aria-hidden="true" />}
          />
        ))}
      </TabsList>
      {documents.map(({ id, body }) => (
        <TabsPanel key={id} value={id}>
          {body}
        </TabsPanel>
      ))}
    </Tabs>
  </Sample>
);

const path = ["Design", "Foundations", "Component library", "Cross-platform navigation patterns"];
export const BreadcrumbOverflow = () => {
  const [depth, setDepth] = useState(path.length - 1);
  return (
    <Sample title="Breadcrumb ellipsis">
      <Breadcrumb
        label="Breadcrumb overflow"
        items={path.slice(0, depth + 1).map((label) => ({ label }))}
        collapseMiddle
        labelMaxWidth="var(--pstdio-empty-height)"
        onNavigate={setDepth}
      />
      {depth < path.length - 1 && (
        <Button css={{ justifySelf: "start" }} onClick={() => setDepth(depth + 1)}>
          Open {path[depth + 1]}
        </Button>
      )}
    </Sample>
  );
};
