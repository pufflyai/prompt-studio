import { Button as SdkButton } from "@ui-sdk/react/button";
import { Input } from "@ui-sdk/react/input";
import type { WorkbenchCore } from "../../model";
import { WorkbenchIcon } from "../../shell/shared/icon";
import { pigeonThreads } from "./pigeon-data";
import { pigeonStore } from "./pigeon-state";
import { useShowcaseStore } from "./showcase-store";

export const PigeonNav = () => {
  const state = useShowcaseStore(pigeonStore);
  return (
    <div
      className="dashboard-row"
      style={{ gap: "var(--pstdio-space-2xl)", height: "100%", paddingInline: "var(--pstdio-space-xl)" }}
    >
      <div className="dashboard-row" style={{ gap: "var(--ui-spacing)", flexShrink: "0" }}>
        <div
          style={{
            width: "calc(var(--ui-spacing) * 7)",
            height: "calc(var(--ui-spacing) * 7)",
            borderRadius: "var(--ui-radius)",
            backgroundColor: "var(--ui-primary)",
            display: "grid",
            placeItems: "center",
          }}
        >
          <WorkbenchIcon name="Send" color="fg.button.primary.default" />
        </div>
        <p className="dashboard-label-subtitle" style={{ fontWeight: 600 }}>
          Pigeon
        </p>
      </div>
      <div style={{ position: "relative", flex: 1, maxWidth: "42rem" }}>
        <div
          style={{
            position: "absolute",
            insetInlineStart: "var(--pstdio-space-xl)",
            top: "50%",
            transform: "translateY(-50%)",
          }}
        >
          <WorkbenchIcon name="Search" color="fg.muted" />
        </div>
        <Input
          aria-label="Search mail"
          value={state.query}
          onChange={(event) => pigeonStore.setState({ query: event.target.value })}
          style={{ paddingInlineStart: "2.5rem" }}
          placeholder="Search mail"
        />
      </div>
      <div className="dashboard-row" style={{ gap: "var(--ui-spacing)", marginInlineStart: "auto" }}>
        <SdkButton aria-label="Help" data-size="xs" data-variant="ghost">
          <WorkbenchIcon name="CircleHelp" />
        </SdkButton>
        <SdkButton aria-label="Settings" data-size="xs" data-variant="ghost">
          <WorkbenchIcon name="Settings" />
        </SdkButton>
      </div>
    </div>
  );
};

export const Folders = (props: { workbench: WorkbenchCore }) => {
  const state = useShowcaseStore(pigeonStore);
  const unread = pigeonThreads.filter((thread) => thread.unread && !state.archivedIds.includes(thread.id)).length;
  const folders = [
    { icon: "Inbox", label: "Inbox", count: unread },
    { icon: "Star", label: "Starred" },
    { icon: "Clock3", label: "Snoozed" },
    { icon: "Send", label: "Sent" },
    { icon: "File", label: "Drafts", count: state.draft.body ? 1 : undefined },
    { icon: "Archive", label: "Archive", count: state.archivedIds.length || undefined },
  ];
  return (
    <div
      className="dashboard-stack"
      style={{ gap: "var(--pstdio-space-2xl)", height: "100%", padding: "var(--pstdio-space-lg)" }}
    >
      <SdkButton
        data-size="md"
        onClick={() => props.workbench.overlays.openOverlay("pigeon.compose")}
        style={{ alignSelf: "flex-start", borderRadius: "var(--ui-radius)" }}
      >
        <WorkbenchIcon name="Pencil" />
        Compose
      </SdkButton>
      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
        {folders.map((folder, index) => (
          <SdkButton
            key={folder.label}
            data-variant={index === 0 ? "subtle" : "ghost"}
            data-size="sm"
            style={{ justifyContent: "flex-start" }}
          >
            <WorkbenchIcon name={folder.icon} />
            {folder.label}
            {folder.count ? (
              <p className="dashboard-text-caption" style={{ marginInlineStart: "auto", fontWeight: 600 }}>
                {folder.count}
              </p>
            ) : null}
          </SdkButton>
        ))}
      </div>
      <div
        className="dashboard-row"
        style={{ gap: "var(--ui-spacing)", marginTop: "auto", padding: "var(--pstdio-space-lg)" }}
      >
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
          <p className="dashboard-text-caption" style={{ fontWeight: 600 }}>
            AS
          </p>
        </div>
        <div className="dashboard-stack" style={{ gap: 0 }}>
          <p className="dashboard-text-small" style={{ fontWeight: 600 }}>
            Alex Stone
          </p>
          <p className="dashboard-text-caption" style={{ color: "var(--ui-muted-foreground)", fontWeight: 400 }}>
            alex@pigeon.test
          </p>
        </div>
      </div>
    </div>
  );
};
