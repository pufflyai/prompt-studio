import { Button } from "@ui-sdk/react/button";
import { Component, type ErrorInfo, type ReactNode } from "react";

import { AlertMessage } from "@/components/primitives/alert";
import { ContentPlaceholder } from "@/components/primitives/content-placeholder";

interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: ReactNode;
  label?: string;
  onError?: (error: Error, info: ErrorInfo) => void;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return {
      error:
        error instanceof Error ? error : new Error(typeof error === "string" ? error : "Unexpected render failure"),
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    if (this.props.onError && this.state.error) this.props.onError(this.state.error, info);
    else console.error("Dashboard error boundary caught an error", error, info);
  }

  handleReset = () => {
    this.setState({ error: null });
    this.props.onReset?.();
  };

  render() {
    const { children, fallback, label } = this.props;
    const { error } = this.state;

    if (error) {
      if (fallback) {
        return fallback;
      }

      return <ErrorFallback error={error} label={label} onReset={this.handleReset} />;
    }

    return children;
  }
}

interface ErrorFallbackProps {
  error: Error;
  label?: string;
  onReset?: () => void;
}

export const ErrorFallback = (props: ErrorFallbackProps) => {
  const { error, label, onReset } = props;

  return (
    <ContentPlaceholder className="pstdio-render-fallback">
      <AlertMessage
        status="error"
        title={label ?? "Something went wrong"}
        endElement={
          onReset ? (
            <Button data-variant="ghost" data-size="2xs" onClick={onReset}>
              Try again
            </Button>
          ) : undefined
        }
      >
        {error.message || "An unexpected error occurred while rendering this section."}
      </AlertMessage>
    </ContentPlaceholder>
  );
};
