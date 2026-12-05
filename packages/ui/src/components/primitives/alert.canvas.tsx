import { Box, Button, Flex, Link, Stack, Text } from "@chakra-ui/react";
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
    <Stack gap="sm" width="lg" maxW="full">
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
            <Stack gap="2xs">
              <Text>{example.message}</Text>
              {requested.includes(example.status) && <Text>Action requested</Text>}
              {expanded.includes(example.status) && <Text>Your work is saved. You can keep using the workspace.</Text>}
            </Stack>
          </AlertMessage>
        ))}
    </Stack>
  );
};
const Actions: Story = {
  id: "primitives-alertmessage--actions",
  render: () => <AlertActionsPreview />,
};
const Statuses: Story = {
  id: "primitives-alertmessage--statuses",
  render: () => (
    <Stack gap="sm">
      <AlertMessage status="info" title="Pipeline saved" />
      <AlertMessage status="success" title="Workspace ready">
        Everything is configured and ready to go.
      </AlertMessage>
      <AlertMessage status="warning" title="Merge conflicts detected" />
      <AlertMessage status="error" title="Hook failed" />
    </Stack>
  ),
};
const Links: Story = {
  render: () => (
    <Stack width="sm" maxW="full" gap="sm">
      <AlertMessage status="error" title="Setup failed. See “https://example.com/setup”.">
        <Stack gap="xs">
          <Text>
            Open (http://localhost:3000/status?check=setup#result), or read https://example.com/guide_(setup).
          </Text>
          <ul>
            <li>{"Open <https://example.com/callback?token=alpha!> to finish setup."}</li>
          </ul>
          <Text>{"See https://example.com/docs/O'Reilly or 'https://example.com/O'Reilly?token=alpha!'."}</Text>
          <Text>
            {"Open 'https://example.com/verify!'—then return here. See https://example.com/status' for details."}
          </Text>
          <Text>{"Compare 'https://example.com/one':'https://example.com/two'…then continue."}</Text>
          <Text>Unsupported link: javascript:alert(1)</Text>
          <Link href="https://example.com/account">Account settings</Link>
        </Stack>
      </AlertMessage>
      <AlertMessage status="warning" title="Update available">
        {`Open https://example.com/releases/${"notices-".repeat(24)}details for details.`}
      </AlertMessage>
    </Stack>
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
      <Stack gap="xs">
        <Text>Review the connection settings, then check again.</Text>
        <Flex gap="xs" wrap="wrap">
          <Button variant="outline">Review settings</Button>
          <Button variant="outline">Check again</Button>
        </Flex>
      </Stack>
    </AlertMessage>
  ),
};
// A problem the user can act on can be closed; only a temporary failure offers Retry.
const Recoverable: Story = {
  id: "primitives-alertmessage--recoverable",
  render: () => (
    <Stack gap="sm">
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
    </Stack>
  ),
};
const LongContent: Story = {
  id: "primitives-alertmessage--long-content",
  render: () => (
    <Box width="sm" maxW="full">
      <AlertMessage
        status="error"
        role="alert"
        title={`Service unavailable: ${"long-service-name".repeat(12)}`}
        onClose={() => {}}
        endElement={<Button>{`Restart ${"unbroken-service-name".repeat(8)}`}</Button>}
      >
        {`Unable to load /${"unbroken-resource-path".repeat(30)}.`}
      </AlertMessage>
    </Box>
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
    <Stack width="sm" maxW="full" height={constrained ? "48" : undefined} minH="0">
      {dismissed ? (
        <>
          <Text>Dismissed</Text>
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
            <Box as="pre">
              {details}
              {requested ? "\nRetry requested" : ""}
            </Box>
          )}
        </AlertMessage>
      )}
    </Stack>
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
    <Stack width="sm" maxW="full">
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
        <Stack>
          <Text>Fix the issue and try again.</Text>
          <Text>{failure}</Text>
        </Stack>
      </AlertMessage>
    </Stack>
  );
};
const RetryFailure: Story = {
  id: "primitives-alertmessage--retry-failure",
  render: () => <RetryFailurePreview />,
};

const PageScrolling: Story = {
  id: "primitives-alertmessage--page-scrolling",
  render: () => (
    <Box height="96" width="lg" maxW="full">
      <ScrollArea viewportProps={{ "aria-label": "Article", role: "region" }}>
        <Stack gap="md" p="sm">
          <AlertMessage status="info" title="Preview notice">
            Keep reading by scrolling over this notice.
          </AlertMessage>
          <AlertMessage status="info" title="Import details" maxH="40">
            {Array.from({ length: 30 }, (_, index) => `Imported document ${index + 1}.`).join("\n")}
          </AlertMessage>
          <Box minH="96">
            <Text>Continue reading the article.</Text>
          </Box>
        </Stack>
      </ScrollArea>
    </Box>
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
