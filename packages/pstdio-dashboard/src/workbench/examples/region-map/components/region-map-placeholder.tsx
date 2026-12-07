import type { WorkbenchRegion } from "../../../model";

interface RegionMapPlaceholderProps {
  region: WorkbenchRegion;
  role: string;
  uri: string;
  name: string;
}

const RegionMapPlaceholderContent = (props: { name: string; role: string; uri: string }) => {
  const { name, role, uri } = props;

  return (
    <>
      <p
        className="dashboard-label-body"
        style={{
          fontWeight: 500,
          color: "var(--ui-foreground)",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {name}
      </p>
      <p
        className="dashboard-label-caption"
        style={{ fontWeight: 500, color: "var(--ui-muted-foreground)", overflowWrap: "anywhere" }}
      >
        {role}
      </p>
      <code
        className="dashboard-label-caption"
        style={{ fontWeight: 400, color: "var(--pstdio-fg-disabled)", overflowWrap: "anywhere" }}
      >
        {uri}
      </code>
    </>
  );
};

// A compact single-line label for the thin strips (headers, status, chrome) where the
// role matters more than the uri.
const RegionMapPlaceholderStrip = (props: { name: string; role: string }) => {
  const { name, role } = props;

  return (
    <div
      className="dashboard-row"
      style={{
        gap: "var(--pstdio-space-md)",
        height: "100%",
        minWidth: 0,
        overflow: "hidden",
        paddingInline: "var(--pstdio-space-md)",
      }}
    >
      <p className="dashboard-label-small" style={{ fontWeight: 500, color: "var(--ui-foreground)", flexShrink: "0" }}>
        {name}
      </p>
      <p
        className="dashboard-label-caption"
        style={{
          fontWeight: 400,
          color: "var(--ui-muted-foreground)",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {role}
      </p>
    </div>
  );
};

export const RegionMapPlaceholder = (props: RegionMapPlaceholderProps) => {
  const { region, name, role, uri } = props;

  if (region === "overlay") {
    return (
      <div
        className="dashboard-row"
        style={{
          height: "100%",
          width: "100%",
          padding: "var(--pstdio-space-md)",
          justifyContent: "center",
          pointerEvents: "none",
        }}
      >
        <div className="dashboard-stack" style={{ gap: "var(--ui-spacing)", pointerEvents: "auto", width: "100%" }}>
          <RegionMapPlaceholderContent name={name} role={role} uri={uri} />
        </div>
      </div>
    );
  }

  if (region === "status") {
    return <RegionMapPlaceholderStrip name={name} role={role} />;
  }

  const isHeaderRegion =
    region === "nav" || region === "main-header" || region === "secondary-header" || region === "side-header";

  if (isHeaderRegion) {
    return <RegionMapPlaceholderStrip name={name} role={role} />;
  }

  if (region === "activity") {
    return (
      <div
        className="dashboard-row"
        style={{
          height: "100%",
          width: "100%",
          justifyContent: "center",
          overflow: "hidden",
          padding: "var(--pstdio-space-md)",
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "var(--pstdio-space-md)",
            alignItems: "center",
            maxHeight: "100%",
            minWidth: 0,
            overflow: "hidden",
            ...{ writingMode: "vertical-rl" },
          }}
        >
          <p
            className="dashboard-label-caption"
            style={{
              fontWeight: 500,
              color: "var(--ui-foreground)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {name}
          </p>
          <p
            className="dashboard-label-caption"
            style={{
              fontWeight: 400,
              color: "var(--ui-muted-foreground)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {role}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className="dashboard-stack"
      style={{
        gap: "var(--pstdio-space-xs)",
        height: "100%",
        minHeight: 0,
        minWidth: 0,
        justifyContent: "center",
        overflow: "hidden",
        padding: "var(--pstdio-space-xl)",
      }}
    >
      <RegionMapPlaceholderContent name={name} role={role} uri={uri} />
    </div>
  );
};
