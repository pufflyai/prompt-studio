import { ListRow } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { FileText, LoaderCircle, MessageCircle, Ticket } from "lucide-react";
import { useState } from "react";
import { ResourceActivityDot as ActivityDot } from "./activity-dot";

export default { title: "UI V1/Resources/Changed since last seen" };

const resources = [
  { id: "session", label: "Release conversation", icon: MessageCircle, tracked: true },
  { id: "note", label: "Release notes", icon: FileText, tracked: true },
  { id: "ticket", label: "Release checklist", icon: Ticket, tracked: false },
];
export const SharedActivity = () => {
  const [active, setActive] = useState("session");
  const [versions, setVersions] = useState<Record<string, number>>({ session: 1, note: 1, ticket: 1 });
  const [seen, setSeen] = useState<Record<string, number>>({ session: 1, note: 1, ticket: 1 });
  const [running, setRunning] = useState(false);
  const unread = (id: string) =>
    id !== active && resources.find((item) => item.id === id)?.tracked && versions[id] > seen[id];
  const open = (id: string) => {
    setActive(id);
    setSeen((current) => ({ ...current, [id]: versions[id] }));
  };
  const change = (id: string) => {
    setVersions((current) => ({ ...current, [id]: current[id] + 1 }));
    if (id === active) setSeen((current) => ({ ...current, [id]: versions[id] + 1 }));
  };
  return (
    <div
      className="dashboard-stack"
      style={{ padding: "var(--pstdio-space-xl)", gap: "var(--pstdio-space-xl)", width: "48rem" }}
    >
      <p className="dashboard-label-title" style={{ fontWeight: 600 }}>
        Shared resource activity
      </p>
      <div className="dashboard-row" style={{ gap: "var(--pstdio-space-lg)", flexWrap: "wrap" }}>
        <SdkButton onClick={() => change(active === "note" ? "session" : "note")}>Change inactive resource</SdkButton>
        <SdkButton onClick={() => change(active)}>Change visible resource</SdkButton>
        <SdkButton onClick={() => setRunning((value) => !value)}>Toggle execution status</SdkButton>
      </div>
      <div style={{ display: "flex", alignItems: "stretch", gap: "var(--pstdio-space-xl)" }}>
        <div
          className="dashboard-stack"
          style={{
            gap: "var(--ui-spacing)",
            width: "20rem",
            flexShrink: "0",
            borderWidth: "1px",
            borderStyle: "solid",
            borderColor: "var(--ui-border)",
            borderRadius: "var(--ui-radius)",
            padding: "var(--pstdio-space-lg)",
          }}
        >
          {resources.map(({ id, label, icon: Icon }) => (
            <ListRow
              key={id}
              id={id}
              label={label}
              icon={<Icon />}
              endContent={unread(id) ? <ActivityDot /> : undefined}
              isSelected={active === id}
              onClick={() => open(id)}
            />
          ))}
        </div>
        <Tabs
          value={active}
          onValueChange={(value) => value !== null && open(value)}
          style={{ flex: "1", minWidth: 0 }}
        >
          <TabsList>
            {resources.map(({ id, label }) => (
              <TabsTab key={id} value={id}>
                {id === "session" && running ? <LoaderCircle aria-label="Running" /> : null}
                <p>{label}</p>
                {unread(id) ? <ActivityDot /> : null}
              </TabsTab>
            ))}
          </TabsList>
          {resources.map(({ id, label, tracked }) => (
            <TabsPanel key={id} value={id} keepMounted>
              <div className="dashboard-stack" style={{ gap: "var(--ui-spacing)", padding: "var(--pstdio-space-xl)" }}>
                <p>{label}</p>
                <p style={{ color: "var(--ui-muted-foreground)" }}>
                  {tracked
                    ? "Viewing acknowledges activity in every presentation."
                    : "This extension has not enabled activity tracking."}
                </p>
              </div>
            </TabsPanel>
          ))}
        </Tabs>
      </div>
    </div>
  );
};
