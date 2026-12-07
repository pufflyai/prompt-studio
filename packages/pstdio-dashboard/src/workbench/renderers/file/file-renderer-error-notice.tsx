import { Button as SdkButton } from "@ui-sdk/react/button";

export const FileRendererErrorNotice = (props: { message: string; onRetry?: () => void }) => {
  const { message, onRetry } = props;
  return (
    <div
      className="dashboard-document-notice"
      style={{
        display: "flex",
        flex: "none",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "var(--pstdio-space-lg)",
        flexWrap: "wrap",
      }}
    >
      <p className="dashboard-label-small" style={{ color: "var(--ui-muted-foreground)", fontWeight: 400 }}>
        {message}
      </p>
      {onRetry ? (
        <SdkButton data-size="xs" data-variant="subtle" onClick={onRetry}>
          Retry
        </SdkButton>
      ) : null}
    </div>
  );
};
