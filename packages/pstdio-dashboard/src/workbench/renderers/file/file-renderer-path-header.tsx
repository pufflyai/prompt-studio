import { Header, resolveFileIconElement, useFileIconThemePreference } from "@pstdio/ui";

export const FileRendererPathHeader = (props: { fileName: string; filePath: string; dirty?: boolean }) => {
  const { fileName, filePath, dirty } = props;
  const { activeFileIconTheme } = useFileIconThemePreference();

  return (
    <Header variant="narrow" flexShrink={0} gap="2xs" bg="bg" borderBottomWidth="1px" borderColor="border.subtle">
      {resolveFileIconElement(fileName, { theme: activeFileIconTheme })}
      <output
        aria-label={`File path ${filePath}`}
        className="dashboard-label-small"
        style={{
          fontWeight: 400,
          color: "var(--ui-muted-foreground)",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {filePath}
      </output>
      {dirty && (
        <p
          role="status"
          aria-label="Unsaved changes"
          title="Unsaved changes (⌘S / Ctrl+S)"
          className="dashboard-label-small"
          style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}
        >
          ●
        </p>
      )}
    </Header>
  );
};
