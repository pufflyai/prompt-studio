import { Button } from "@ui-sdk/react/button";
import { useState } from "react";
import type { createMarkdownSessionDocument } from "../../shared/markdown-session-document";
import "../../theme/markdown-editor-presentation.css";

interface MarkdownCompositionRecoveryProps {
  binding: ReturnType<typeof createMarkdownSessionDocument>;
}

/** Matches Public text sessions / Lifecycle And Recovery, committed and presented before adoption. */
export const MarkdownCompositionRecovery = (props: MarkdownCompositionRecoveryProps) => {
  const { binding } = props;
  const [discardError, setDiscardError] = useState(false);
  return (
    <div className="pstdio-markdown-recovery pstdio-stack">
      <div
        className="pstdio-flex"
        style={{
          gap: "var(--pstdio-space-lg)",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
        }}
      >
        <div className="pstdio-flex" style={{ gap: "var(--pstdio-space-md)", alignItems: "center" }}>
          <span>Your draft is kept here.</span>
        </div>
        <div className="pstdio-flex" style={{ gap: "var(--pstdio-space-md)" }}>
          <Button data-size="2xs" data-variant="ghost" onClick={() => setDiscardError(!binding.cancelComposition())}>
            Discard draft
          </Button>
          <Button
            data-size="2xs"
            data-variant="secondary"
            onClick={() => {
              setDiscardError(false);
              void Promise.resolve(binding.retry()).catch(() => {});
            }}
          >
            Retry
          </Button>
        </div>
      </div>
      {discardError && (
        <span role="alert" className="pstdio-markdown-recovery-error">
          Wait for this save before discarding the draft.
        </span>
      )}
    </div>
  );
};
