import { createWorkbench } from "../../../model";
export const createViewsWorkbench = () => {
  const workbench = createWorkbench();
  workbench.registerModule({
    id: "host.guide",
    activate(ctx) {
      // A View defines reusable content. Registering it opens nothing.
      ctx.views.registerView({
        id: "host.guide",
        title: "Guide",
        body: {
          kind: "react",
          render: ({ instance }) => (
            <div
              className="dashboard-stack"
              style={{
                gap: "var(--pstdio-space-lg)",
                height: "100%",
                padding: "var(--pstdio-space-2xl)",
                backgroundColor: "var(--ui-background)",
              }}
            >
              <p className="dashboard-label-heading" style={{ fontWeight: 600 }}>
                {instance.title}
              </p>
              <p style={{ color: "var(--ui-muted-foreground)" }}>A View owns this trusted React content.</p>
              <p style={{ color: "var(--ui-muted-foreground)" }}>
                The Instance details View to the right is registered once and placed twice. Close it in the Side Panel,
                then reopen it from that region's add menu. The Secondary Panel copy starts closed.
              </p>
            </div>
          ),
        },
      });
      // One View can back many placements. Each visible instance gets its own
      // render input describing where it is mounted.
      ctx.views.registerView({
        id: "host.instance-info",
        title: "Instance details",
        body: {
          kind: "react",
          render: ({ instance }) => (
            <div
              className="dashboard-stack"
              style={{
                gap: "var(--pstdio-space-lg)",
                height: "100%",
                padding: "var(--pstdio-space-2xl)",
                backgroundColor: "var(--ui-background)",
              }}
            >
              <p className="dashboard-label-subtitle" style={{ fontWeight: 600 }}>
                {instance.title}
              </p>
              <p style={{ color: "var(--ui-muted-foreground)" }}>
                Placement owner: <code>{instance.placementIdentity?.kind ?? "none"}</code>
              </p>
              <p style={{ color: "var(--ui-muted-foreground)" }}>
                Instance key: <code>{instance.placementIdentity?.instanceKey ?? "default"}</code>
              </p>
            </div>
          ),
        },
      });
      // Placements decide where a View appears and how it may open and close.
      ctx.shellPlacements.registerPlacement({
        id: "host.guide",
        item: {
          kind: "view",
          presence: "fixed",
          view: {
            kind: "view",
            id: "host.guide",
          },
        },
        region: "main",
      });
      ctx.shellPlacements.registerPlacement({
        id: "host.instance-info.side",
        item: {
          kind: "view",
          presence: "open",
          view: {
            kind: "view",
            id: "host.instance-info",
          },
        },
        region: "side",
      });
      ctx.shellPlacements.registerPlacement({
        id: "host.instance-info.secondary",
        item: {
          kind: "view",
          presence: "closed",
          view: {
            kind: "view",
            id: "host.instance-info",
          },
        },
        region: "secondary",
      });
    },
  });
  return workbench;
};
