import { createWorkbench } from "../../../model";

export const createPlaceholderWorkbench = () => {
  const workbench = createWorkbench();
  workbench.registerModule({
    id: "host.empty-state",
    activate(ctx) {
      ctx.views.registerView({
        id: "host.empty-state",
        title: "Empty main",
        body: {
          kind: "react",
          render: () => (
            <div
              className="dashboard-stack"
              style={{
                gap: "var(--pstdio-space-md)",
                height: "100%",
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: "var(--ui-background)",
              }}
            >
              <p className="dashboard-label-heading" style={{ fontWeight: 600 }}>
                Nothing is open
              </p>
              <p style={{ color: "var(--ui-muted-foreground)" }}>Open a tool to replace this placeholder.</p>
            </div>
          ),
        },
      });
      ctx.placeholders.registerPlaceholder({
        id: "host.empty-state",
        viewId: "host.empty-state",
        region: "main",
      });
    },
  });
  return workbench;
};
