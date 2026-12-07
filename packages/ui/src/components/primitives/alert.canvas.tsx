import { Box, Button, Link } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { createCanvasExampleNavigator } from "@/docs/canvas-example-navigator";
import { AlertMessage } from "./alert";
import { ScrollArea } from "./scroll-area";

const meta = {
  title: "UI V1/Design system/Components/Feedback/Alert",
  component: AlertMessage,
  description:
    "Titles and descriptions wrap and scroll within the alert. Alerts use at most half the viewport, capped at 24rem, and shrink inside constrained flex layouts. Error alerts include Copy error message, which copies the complete title and message. Recorded conversation errors use dismissible=false and the full message width. Extension webviews need clipboard.write. Place recovery controls in endElement for a wrapping bottom-right footer outside the scrolling content. Dismiss buttons align with the alert’s trailing content edge and the first title line. Both use compact ghost buttons with hover, focus, and pressed backgrounds tinted by the alert's semantic color.",
} satisfies CanvasMeta<typeof AlertMessage>;
export default {
  title: "UI V1/Design system/Components/Feedback/Alert",
  description:
    "Titles and descriptions wrap and scroll within the alert. Alerts use at most half the viewport, capped at 24rem, and shrink inside constrained flex layouts. Error alerts include Copy error message, which copies the complete title and message. Recorded conversation errors use dismissible=false and the full message width. Extension webviews need clipboard.write. Place recovery controls in endElement for a wrapping bottom-right footer outside the scrolling content. Dismiss buttons align with the alert’s trailing content edge and the first title line. Both use compact ghost buttons with hover, focus, and pressed backgrounds tinted by the alert's semantic color.",
  fullscreen: true,
};
type Story = CanvasFrame<typeof AlertMessage>;
const examples = [
  {
    status: "info",
    title: "Connection restored",
    message: "Your workspace is connected again.",
    action: "View connection",
  },
  { status: "success", title: "Workspace ready", message: "Extensions loaded successfully.", action: "Open workspace" },
  {
    status: "warning",
    title: "Indexing paused",
    message: "Search may be incomplete until indexing resumes.",
    action: "Resume indexing",
  },
  {
    status: "error",
    title: "Extension runtime stopped",
    message: "The process ended unexpectedly. Restart it to recover.",
    action: "Restart service",
  },
] as const;
const AlertActionsPreview = () => {
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [requested, setRequested] = useState<string[]>([]);
  const [expanded, setExpanded] = useState<string[]>([]);
  return (
    <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-lg)", width: "32rem", maxWidth: "100%" }}>
      <Button
        alignSelf="flex-start"
        size="xs"
        onClick={() => {
          setDismissed([]);
          setRequested([]);
          setExpanded([]);
        }}
      >
        Reset alerts
      </Button>
      {examples
        .filter((example) => !dismissed.includes(example.status))
        .map((example) => (
          <AlertMessage
            key={example.status}
            role="alert"
            status={example.status}
            title={example.title}
            closeLabel={`Dismiss ${example.status} notice`}
            onClose={() => setDismissed([...dismissed, example.status])}
            endElement={
              <>
                <Button onClick={() => setRequested([...requested, example.status])}>{example.action}</Button>
                <Button onClick={() => setExpanded([...expanded, example.status])}>Show details</Button>
              </>
            }
          >
            <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
              <p>{example.message}</p>
              {requested.includes(example.status) && <p>Action requested</p>}
              {expanded.includes(example.status) && <p>Your work is saved. You can keep using the workspace.</p>}
            </div>
          </AlertMessage>
        ))}
    </div>
  );
};
const Actions: Story = {
  id: "primitives-alertmessage--actions",
  render: () => <AlertActionsPreview />,
};
const Statuses: Story = {
  id: "primitives-alertmessage--statuses",
  render: () => (
    <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
      <AlertMessage status="info" title="Pipeline saved" />
      <AlertMessage status="success" title="Workspace ready">
        Everything is configured and ready to go.
      </AlertMessage>
      <AlertMessage status="warning" title="Merge conflicts detected" />
      <AlertMessage status="error" title="Hook failed" />
    </div>
  ),
};
const Links: Story = {
  render: () => (
    <div className="pstdio-stack" style={{ width: "24rem", maxWidth: "100%", gap: "var(--pstdio-space-lg)" }}>
      <AlertMessage status="error" title="Setup failed. See “https://example.com/setup”.">
        <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-md)" }}>
          <p>Open (http://localhost:3000/status?check=setup#result), or read https://example.com/guide_(setup).</p>
          <ul>
            <li>{"Open <https://example.com/callback?token=alpha!> to finish setup."}</li>
          </ul>
          <p>{"See https://example.com/docs/O'Reilly or 'https://example.com/O'Reilly?token=alpha!'."}</p>
          <p>{"Open 'https://example.com/verify!'—then return here. See https://example.com/status' for details."}</p>
          <p>{"Compare 'https://example.com/one':'https://example.com/two'…then continue."}</p>
          <p>Unsupported link: javascript:alert(1)</p>
          <Link href="https://example.com/account">Account settings</Link>
        </div>
      </AlertMessage>
      <AlertMessage status="warning" title="Update available">
        {`Open https://example.com/releases/${"notices-".repeat(24)}details for details.`}
      </AlertMessage>
    </div>
  ),
};
const NarrowActions: Story = {
  id: "primitives-alertmessage--narrow-actions",
  render: () => (
    <Box width="2xs" maxW="full">
      <AlertMessage
        role="alert"
        status="error"
        title="Extension runtime stopped"
        onClose={() => {}}
        endElement={
          <>
            <Button>Restart service</Button>
            <Button>Show diagnostic details</Button>
          </>
        }
      >
        The process ended unexpectedly. Your work is saved.
      </AlertMessage>
    </Box>
  ),
};
const WarningActions: Story = {
  id: "primitives-alertmessage--warning-actions",
  render: () => (
    <AlertMessage status="warning" title="No connection available">
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-md)" }}>
        <p>Review the connection settings, then check again.</p>
        <div className="pstdio-flex" style={{ gap: "var(--pstdio-space-md)", flexWrap: "wrap" }}>
          <Button variant="outline">Review settings</Button>
          <Button variant="outline">Check again</Button>
        </div>
      </div>
    </AlertMessage>
  ),
};
// A problem the user can act on can be closed; only a temporary failure offers Retry.
const Recoverable: Story = {
  id: "primitives-alertmessage--recoverable",
  render: () => (
    <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
      <AlertMessage
        status="error"
        title="Could not load conversation"
        onClose={() => {}}
        endElement={<Button>Retry</Button>}
      >
        The server had a temporary problem.
      </AlertMessage>
      <AlertMessage status="error" title="Could not load conversation" onClose={() => {}}>
        This session no longer exists.
      </AlertMessage>
    </div>
  ),
};
const LongContent: Story = {
  id: "primitives-alertmessage--long-content",
  render: () => (
    <div style={{ width: "24rem", maxWidth: "100%" }}>
      <AlertMessage
        status="error"
        role="alert"
        title={`Service unavailable: ${"long-service-name".repeat(12)}`}
        onClose={() => {}}
        endElement={<Button>{`Restart ${"unbroken-service-name".repeat(8)}`}</Button>}
      >
        {`Unable to load /${"unbroken-resource-path".repeat(30)}.`}
      </AlertMessage>
    </div>
  ),
};
const VariableContentPreview = (props: { titleOnly?: boolean; constrained?: boolean }) => {
  const { titleOnly = false, constrained = false } = props;
  const [requested, setRequested] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const details = Array.from({ length: 100 }, (_, index) => `Diagnostic ${index}: /${"resource-path".repeat(10)}`).join(
    "\n",
  );
  return (
    <div
      className="pstdio-stack"
      style={{
        width: "24rem",
        maxWidth: "100%",
        height: constrained ? "calc(var(--ui-spacing) * 48)" : undefined,
        minHeight: 0,
      }}
    >
      {dismissed ? (
        <>
          <p>Dismissed</p>
          <Button
            onClick={() => {
              setDismissed(false);
              setRequested(false);
            }}
          >
            Reset alert
          </Button>
        </>
      ) : (
        <AlertMessage
          status="error"
          role="alert"
          title={titleOnly ? details : "Service unavailable"}
          onClose={() => setDismissed(true)}
          endElement={<Button onClick={() => setRequested(true)}>{requested ? "Requested" : "Retry"}</Button>}
        >
          {titleOnly ? null : (
            <pre>
              {details}
              {requested ? "\nRetry requested" : ""}
            </pre>
          )}
        </AlertMessage>
      )}
    </div>
  );
};
const VariableContent: Story = {
  id: "primitives-alertmessage--variable-content",
  render: () => <VariableContentPreview />,
};
const VariableTitle: Story = {
  id: "primitives-alertmessage--variable-title",
  render: () => <VariableContentPreview titleOnly />,
};
const ConstrainedContent: Story = {
  id: "primitives-alertmessage--constrained-content",
  render: () => <VariableContentPreview constrained />,
};

const RetryFailurePreview = () => {
  const [failure, setFailure] = useState("Git is unavailable.");
  const [retrying, setRetrying] = useState(false);
  return (
    <div className="pstdio-stack" style={{ width: "24rem", maxWidth: "100%" }}>
      <Button
        disabled={!retrying}
        onClick={() => {
          setFailure("The project folder cannot be written.");
          setRetrying(false);
        }}
      >
        Finish retry
      </Button>
      <AlertMessage
        status="error"
        title="Project setup did not finish"
        endElement={
          <Button disabled={retrying} onClick={() => setRetrying(true)}>
            Retry setup
          </Button>
        }
      >
        <div className="pstdio-stack">
          <p>Fix the issue and try again.</p>
          <p>{failure}</p>
        </div>
      </AlertMessage>
    </div>
  );
};
const RetryFailure: Story = {
  id: "primitives-alertmessage--retry-failure",
  render: () => <RetryFailurePreview />,
};

const PageScrolling: Story = {
  id: "primitives-alertmessage--page-scrolling",
  render: () => (
    <div style={{ height: "calc(var(--ui-spacing) * 96)", width: "32rem", maxWidth: "100%" }}>
      <ScrollArea viewportProps={{ "aria-label": "Article", role: "region" }}>
        <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xl)", padding: "var(--pstdio-space-lg)" }}>
          <AlertMessage status="info" title="Preview notice">
            Keep reading by scrolling over this notice.
          </AlertMessage>
          <AlertMessage status="info" title="Import details" style={{ maxHeight: "10rem" }}>
            {Array.from({ length: 30 }, (_, index) => `Imported document ${index + 1}.`).join("\n")}
          </AlertMessage>
          <div style={{ minHeight: "calc(var(--ui-spacing) * 96)" }}>
            <p>Continue reading the article.</p>
          </div>
        </div>
      </ScrollArea>
    </div>
  ),
};

const Examples = createCanvasExampleNavigator(meta, {
  Actions,
  Statuses,
  Links,
  NarrowActions,
  WarningActions,
  Recoverable,
  LongContent,
  VariableContent,
  VariableTitle,
  ConstrainedContent,
  RetryFailure,
  PageScrolling,
});
const ExamplePage = { name: "Explore", render: () => <Examples /> };

export { ExamplePage as Actions };
