import { createGlyphIcon, ProgressButton, type ProgressButtonProps } from "@pstdio/ui";
import { useState } from "react";

const CopyIcon = createGlyphIcon("copy");

export const CopyStartupDiagnosticsButton = (props: {
  copyDiagnostics: () => Promise<void>;
  variant?: ProgressButtonProps["variant"];
}) => {
  const { copyDiagnostics, variant } = props;
  const [status, setStatus] = useState<"ready" | "copying" | "copied" | "failed">("ready");
  const copy = async () => {
    setStatus("copying");
    try {
      await copyDiagnostics();
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  };
  let label = "Copy diagnostics";
  if (status === "copied") label = "Copied";
  if (status === "failed") label = "Copy failed. Try again.";
  return (
    <ProgressButton
      variant={variant}
      aria-label="Copy diagnostics"
      loading={status === "copying"}
      loadingText="Copying…"
      onClick={copy}
    >
      <CopyIcon />
      {label}
    </ProgressButton>
  );
};
