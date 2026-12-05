/** @jsxImportSource @emotion/react */
import {
  Alert,
  Button,
  Card,
  EmptyState,
  IconButton,
  Progress,
  ProgressIndicator,
  ProgressLabel,
  ProgressTrack,
  ProgressValue,
  Skeleton,
} from "@pstdio/ui-core/components";
import {
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CirclePause,
  CircleStop,
  ClockAlert,
  FileText,
  LoaderCircle,
  X,
} from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { Badge, GallerySection, muted, row, Sample } from "./layout";
import { PerformanceWidgetExample, StatusWidgetExample } from "./status-widget";

const alerts = [
  ["info", "Pipeline saved"],
  ["success", "Workspace ready"],
  ["warning", "Merge conflicts detected"],
  ["error", "Hook failed"],
] as const;

const sessionIndicators = [
  { label: "Pending", Icon: CircleDashed, color: "--ui-muted-foreground" },
  { label: "Running", Icon: LoaderCircle, color: "--pstdio-fg-info" },
  { label: "Awaiting input", Icon: CircleDot, color: "--pstdio-fg-warning" },
  { label: "Queued", Icon: ClockAlert, color: "--pstdio-fg-info" },
  { label: "Completed", Icon: CircleCheck, color: "--pstdio-fg-success" },
  { label: "Failed", Icon: CircleAlert, color: "--pstdio-fg-error" },
  { label: "Canceled", Icon: CircleStop, color: "--pstdio-fg-warning" },
  { label: "Disconnected", Icon: CirclePause, color: "--pstdio-fg-warning" },
];

const ClosableAlertExample = () => {
  const [alert, setAlert] = useState<"error" | "recovered">("error");
  const [showAlert, setShowAlert] = useState(true);
  const close = useRef<HTMLButtonElement>(null);
  const show = useRef<HTMLButtonElement>(null);
  const focusPending = useRef(false);

  useLayoutEffect(() => {
    if (!focusPending.current) return;
    focusPending.current = false;
    (showAlert ? close : show).current?.focus();
  }, [showAlert]);

  return (
    <Sample title="Closable alert">
      <div css={{ display: "grid" }}>
        <div inert={!showAlert} css={{ gridArea: "1 / 1", visibility: showAlert ? undefined : "hidden" }}>
          <Alert
            tone={alert === "error" ? "error" : "success"}
            end={
              <IconButton
                ref={close}
                aria-label="Close alert"
                css={{
                  inlineSize: "var(--pstdio-control-height-xs)",
                  blockSize: "var(--pstdio-control-height-xs)",
                  padding: 0,
                  "&&": { borderColor: "transparent" },
                }}
                onClick={() => {
                  focusPending.current = true;
                  setShowAlert(false);
                }}
              >
                <X data-pstdio-icon="base" aria-hidden="true" />
              </IconButton>
            }
          >
            <p role="status">{alert === "error" ? "Could not load conversation." : "Conversation recovered."}</p>
            <div css={{ minBlockSize: "var(--pstdio-tree-row-height)", marginBlockStart: "var(--ui-spacing)" }}>
              {alert === "error" && (
                <Button
                  className="pstdio-action-compact"
                  onClick={() => {
                    setAlert("recovered");
                    close.current?.focus();
                  }}
                >
                  Retry
                </Button>
              )}
            </div>
          </Alert>
        </div>
        {!showAlert && (
          <Button
            ref={show}
            className="pstdio-action-compact"
            css={[{ gridArea: "1 / 1", justifySelf: "start", alignSelf: "start" }]}
            onClick={() => {
              focusPending.current = true;
              setAlert("error");
              setShowAlert(true);
            }}
          >
            Show alert
          </Button>
        )}
      </div>
    </Sample>
  );
};

export const Feedback = () => {
  const [hasDocument, setHasDocument] = useState(false);
  const [pipelineStatus, setPipelineStatus] = useState("");

  return (
    <GallerySection title="Feedback & status">
      <Sample title="Alerts">
        {alerts.map(([tone, title]) => (
          <Alert key={tone} tone={tone}>
            <p>{title}</p>
          </Alert>
        ))}
      </Sample>
      <ClosableAlertExample />
      <Sample title="Empty state" css={{ gridTemplateRows: "auto 1fr" }}>
        <EmptyState>
          <FileText size="var(--pstdio-control-height-compact)" aria-hidden="true" />
          <strong>{hasDocument ? "Example document added" : "No documents yet"}</strong>
          <p css={muted}>{hasDocument ? "analysis/report.md" : "Add a document to start an extraction."}</p>
          <Button onClick={() => setHasDocument(!hasDocument)}>
            {hasDocument ? "Remove example document" : "Add example document"}
          </Button>
        </EmptyState>
      </Sample>
      <Sample title="Session indicator">
        <div css={row}>
          {sessionIndicators.map(({ label, Icon, color }) => (
            <span key={label} css={row}>
              <Icon data-pstdio-icon="base" aria-hidden="true" css={{ color: `var(${color})` }} /> {label}
            </span>
          ))}
        </div>
        <Progress value={65}>
          <ProgressLabel>Validation</ProgressLabel>
          <ProgressValue />
          <ProgressTrack>
            <ProgressIndicator />
          </ProgressTrack>
        </Progress>
      </Sample>
      <StatusWidgetExample />
      <PerformanceWidgetExample />
      <Sample title="Placeholder">
        <div role="status" aria-label="Loading example content" css={{ display: "grid", gap: "var(--ui-spacing)" }}>
          {[55, 85, 68].map((width) => (
            <Skeleton key={width} style={{ inlineSize: `${width}%` }} />
          ))}
        </div>
      </Sample>
      <Sample title="Cards">
        <Card>
          <div css={row}>
            <strong>Fraud review pipeline</strong>
            <Badge>Pipeline</Badge>
          </div>
          <p css={muted}>Checks incoming claims for anomalies.</p>
          {pipelineStatus && <p role="status">{pipelineStatus}</p>}
          <div css={[row, { justifyContent: "flex-end" }]}>
            <Button className="pstdio-action-compact" onClick={() => setPipelineStatus("Example pipeline canceled.")}>
              Cancel
            </Button>
            <Button
              className="pstdio-action-compact"
              data-variant="solid"
              onClick={() => setPipelineStatus("Example pipeline completed.")}
            >
              Run
            </Button>
          </div>
        </Card>
        <Card>Simple card content</Card>
      </Sample>
    </GallerySection>
  );
};
