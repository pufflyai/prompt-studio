import { LoadingState } from "@pstdio/ui";
import { Skeleton } from "@pstdio/ui-core/components";

// Pages and panels show the animated logo. Workbench chrome keeps its shape with a skeleton,
// so the action bar, navigation and status bar don't flash a centered loader.
export type WebviewLoadingKind = "page" | "icons" | "rows" | "line";

export const webviewLoadingKind = (region: string, contentSized: boolean): WebviewLoadingKind => {
  if (contentSized || region === "status" || region.endsWith("-header")) return "line";
  if (region === "nav" || region === "sidenav") return "rows";
  if (region === "activity" || region.endsWith("-menu")) return "icons";
  return "page";
};

// Fixed widths keep the placeholder identical on every mount.
const rowWidths = ["7rem", "5.5rem", "8.5rem", "6rem", "7.5rem", "5rem"];

const Placeholder = (props: { kind: WebviewLoadingKind }) => {
  const { kind } = props;
  if (kind === "page") return <LoadingState />;
  if (kind === "icons") {
    return (
      <div
        className="dashboard-stack"
        style={{
          gap: "var(--pstdio-space-lg)",
          flex: "1",
          alignItems: "center",
          paddingBlock: "var(--pstdio-space-lg)",
        }}
      >
        {rowWidths.slice(0, 5).map((width) => (
          <Skeleton
            key={width}
            style={{
              width: "calc(var(--ui-spacing) * 6)",
              height: "calc(var(--ui-spacing) * 6)",
              borderRadius: "var(--ui-radius)",
            }}
          />
        ))}
      </div>
    );
  }
  if (kind === "rows") {
    return (
      <div
        className="dashboard-stack"
        style={{ gap: "var(--pstdio-space-lg)", flex: "1", padding: "var(--pstdio-space-lg)" }}
      >
        {rowWidths.map((width) => (
          <div key={width} className="dashboard-row" style={{ gap: "var(--pstdio-space-md)" }}>
            <Skeleton
              style={{
                width: "calc(var(--ui-spacing) * 4)",
                height: "calc(var(--ui-spacing) * 4)",
                borderRadius: "var(--ui-radius)",
                flexShrink: 0,
              }}
            />
            <Skeleton
              style={{ width: width, height: "calc(var(--ui-spacing) * 3)", borderRadius: "var(--ui-radius)" }}
            />
          </div>
        ))}
      </div>
    );
  }
  return (
    <div
      className="dashboard-row"
      style={{ gap: "var(--ui-spacing)", flex: "1", paddingInline: "var(--pstdio-space-xs)" }}
    >
      <Skeleton
        style={{
          width: "100%",
          height: "calc(var(--ui-spacing) * 3)",
          minWidth: "calc(var(--ui-spacing) * 6)",
          borderRadius: "var(--ui-radius)",
        }}
      />
    </div>
  );
};

export const WebviewLoading = (props: { kind: WebviewLoadingKind; background: string }) => {
  const { kind, background } = props;
  return (
    <div style={{ position: "absolute", inset: 0, display: "flex", background, zIndex: 1 }}>
      <Placeholder kind={kind} />
    </div>
  );
};
