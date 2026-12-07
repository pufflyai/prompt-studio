import { Skeleton } from "@pstdio/ui-core/components";
import { Button } from "@ui-sdk/react/button";
import { lazy, Suspense } from "react";
import { AlertMessage } from "@/components/primitives/alert";
import { ErrorBoundary } from "@/components/primitives/error-boundary";
import { installPrismGlobal } from "@/utils/prism";
import type { RichMessageProps } from "./rich-message/rich-message";
import "./theme/markdown-editor-presentation.css";

// Keep the UI entry lightweight and initialize Prism before Lexical evaluates.
// A shared lazy type also renders later history rows without a loading-height change.
const Message = lazy(async () => {
  await installPrismGlobal();
  return { default: (await import("./rich-message/rich-message")).RichMessage };
});

export const LazyRichMessage = (props: RichMessageProps) => (
  <ErrorBoundary
    fallback={
      <AlertMessage
        status="error"
        title="Could not load the message"
        endElement={
          <Button data-size="2xs" data-variant="ghost" onClick={() => window.location.reload()}>
            Reload
          </Button>
        }
      />
    }
  >
    <Suspense
      fallback={
        <div className="pstdio-markdown-skeleton-lines" role="status" aria-label="Loading message">
          <Skeleton />
          <Skeleton />
        </div>
      }
    >
      <Message {...props} />
    </Suspense>
  </ErrorBoundary>
);
