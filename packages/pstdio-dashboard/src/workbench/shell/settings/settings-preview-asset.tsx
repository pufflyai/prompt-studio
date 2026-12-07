import { DeleteConfirmationModal, ScrollArea } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { useState } from "react";
import { WorkbenchIcon } from "../shared/icon";
import { SettingsHeaderContent, useSettingsChanges } from "./settings-page-context";

const initialContent = "# Bug fix\n\nDescribe the issue, expected behavior and reproduction steps.\n";
// Synthetic asset controls share the production settings header and draft guard.
export const PreviewAsset = (props: { kind: "skill" | "template" }) => {
  const editable = props.kind === "template";
  const [deleting, setDeleting] = useState(false);
  useSettingsChanges(
    editable
      ? {
          dirty: false,
          onSave: () => {},
          onReset: () => {},
        }
      : undefined,
  );
  return (
    <div className="dashboard-stack" style={{ gap: 0, flex: "1", minHeight: 0 }}>
      <SettingsHeaderContent description={editable ? "A template for reporting and fixing bugs." : undefined}>
        {editable ? (
          <SdkButton
            data-size="sm"
            data-variant="ghost"
            aria-label="Delete template"
            onClick={() => setDeleting(true)}
            style={{ color: "var(--ui-destructive)" }}
          >
            <WorkbenchIcon name="Trash2" size="1em" />
          </SdkButton>
        ) : null}
      </SettingsHeaderContent>
      {editable ? (
        // Canvas's blob module loader cannot load Monaco worker URLs yet; the real template view uses CodeEditor.
        <ScrollArea
          contentProps={{
            style: {
              padding: "var(--pstdio-space-md)",
              backgroundColor: "var(--pstdio-code-editor-background, var(--ui-background))",
            },
          }}
          style={{ flex: 1, minHeight: 0 }}
        >
          <pre style={{ fontFamily: "var(--ui-font-mono)", margin: 0 }}>{initialContent}</pre>
        </ScrollArea>
      ) : (
        <div
          style={{
            display: "flex",
            alignItems: "stretch",
            gap: 0,
            flex: "1",
            minHeight: 0,
            borderTopWidth: "1px",
            borderTopStyle: "solid",
          }}
        >
          <Tabs
            defaultValue="info"
            style={{
              width: "16rem",
              minHeight: 0,
              flexShrink: 0,
              borderRight: "1px solid var(--ui-border)",
              display: "flex",
              flexDirection: "column",
            }}
          >
            <TabsList style={{ flexShrink: 0, paddingBlock: "var(--pstdio-space-lg)" }}>
              <TabsTab value="info">Info</TabsTab>
              <TabsTab value="files">Files</TabsTab>
            </TabsList>
            <TabsPanel value="info" keepMounted style={{ flex: "1", minHeight: 0, padding: 0 }}>
              <ScrollArea
                contentProps={{ style: { padding: "var(--pstdio-space-md)" } }}
                style={{ height: "100%", minHeight: 0 }}
              >
                <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
                  <p>Name: create-ticket</p>
                  <p>Version: 1.2.0</p>
                  <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-md)" }}>
                    <p>Description:</p>
                    <p style={{ color: "var(--ui-muted-foreground)" }}>
                      Create planner tickets from a short request, with a clear problem, expected behavior and
                      validation steps.
                    </p>
                  </div>
                </div>
              </ScrollArea>
            </TabsPanel>
            <TabsPanel value="files" keepMounted style={{ flex: "1", minHeight: 0, padding: 0 }}>
              <ScrollArea
                contentProps={{ style: { padding: "var(--pstdio-space-sm)" } }}
                style={{ height: "100%", minHeight: 0 }}
              >
                <p>SKILL.md</p>
              </ScrollArea>
            </TabsPanel>
          </Tabs>
          <ScrollArea contentProps={{ style: { padding: "var(--pstdio-space-lg)" } }} style={{ flex: 1, minWidth: 0 }}>
            <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)" }}>
              <p className="dashboard-label-subtitle" style={{ fontWeight: 600 }}>
                Create ticket
              </p>
              <p>Create a ticket with a clear problem, expected behavior and validation steps.</p>
            </div>
          </ScrollArea>
        </div>
      )}
      <DeleteConfirmationModal
        open={deleting}
        onClose={() => setDeleting(false)}
        onDelete={async () => setDeleting(false)}
        headline="Delete template"
        notificationText="Deletion is permanent. Reset changes cannot restore a deleted template. This preview uses synthetic data."
        buttonText="Delete template"
      />
    </div>
  );
};
