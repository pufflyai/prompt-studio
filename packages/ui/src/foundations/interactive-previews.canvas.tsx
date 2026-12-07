import { Box, Button, Dialog, Field, Input, Link, Popover, Portal, Text } from "@chakra-ui/react";
import { useState } from "react";
import { Checkbox, ScrollArea, Switch } from "@/components/primitives";

// This is the component viewport being demonstrated, not the surrounding documentation panel.
const controlsScrollViewportHeight = 180;

export default { title: "Extensions/UI Canvas/Interactive frames" };

export const ProjectForm = () => {
  const [name, setName] = useState("My workspace");
  const [submitted, setSubmitted] = useState(false);
  return (
    <div
      className="pstdio-stack"
      style={{ padding: "var(--pstdio-space-xl)", gap: "var(--pstdio-space-xl)", height: "100%" }}
    >
      <Text textStyle="heading/S">Create a project</Text>
      <Field.Root>
        <Field.Label>Project name</Field.Label>
        <Input
          size="sm"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setSubmitted(false);
          }}
        />
      </Field.Root>
      <Checkbox defaultChecked>Open when ready</Checkbox>
      <div className="pstdio-flex" style={{ gap: "var(--pstdio-space-lg)" }}>
        <Button variant="primary" onClick={() => setSubmitted(true)}>
          Create project
        </Button>
        <Button disabled>Connect account</Button>
      </div>
      {submitted && (
        <Text role="status" textStyle="paragraph/S/regular">
          Preview created: {name}
        </Text>
      )}
      <Link href="#canvas-item=controls">Explore shared controls</Link>
    </div>
  );
};
export const Controls = () => (
  <div
    className="pstdio-stack"
    style={{ padding: "var(--pstdio-space-xl)", gap: "var(--pstdio-space-xl)", height: "100%", minHeight: 0 }}
  >
    <Text textStyle="heading/S">Shared controls</Text>
    <Switch defaultChecked>Live preview</Switch>
    <Input size="sm" readOnly value="Read-only example" aria-label="Read-only example" />
    <div className="pstdio-flex" style={{ gap: "var(--pstdio-space-lg)" }}>
      <Popover.Root>
        <Popover.Trigger asChild>
          <Button>Open popover</Button>
        </Popover.Trigger>
        <Portal>
          <Popover.Positioner>
            <Popover.Content>
              <Popover.Body>
                <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
                  <p>Native portal</p>
                  <Input size="sm" placeholder="Popover draft" />
                  <Link href="#canvas-item=project-form">Project form</Link>
                </div>
              </Popover.Body>
            </Popover.Content>
          </Popover.Positioner>
        </Portal>
      </Popover.Root>
      <Dialog.Root>
        <Dialog.Trigger asChild>
          <Button>Open dialog</Button>
        </Dialog.Trigger>
        <Portal>
          <Dialog.Backdrop />
          <Dialog.Positioner>
            <Dialog.Content>
              <Dialog.Header>
                <Dialog.Title>Preview dialog</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                <Input size="sm" placeholder="Dialog draft" />
              </Dialog.Body>
              <Dialog.Footer>
                <Dialog.ActionTrigger asChild>
                  <Button>Close</Button>
                </Dialog.ActionTrigger>
              </Dialog.Footer>
            </Dialog.Content>
          </Dialog.Positioner>
        </Portal>
      </Dialog.Root>
    </div>
    <Box flex="1" minH="0" borderWidth="1px" borderColor="border.subtle" borderRadius="xs">
      <ScrollArea style={{ height: controlsScrollViewportHeight }}>
        <div className="pstdio-stack" style={{ padding: "var(--pstdio-space-lg)", gap: "var(--pstdio-space-lg)" }}>
          {Array.from({ length: 15 }, (_, index) => (
            <Text key={index} textStyle="paragraph/S/regular">
              Sample row {index + 1}
            </Text>
          ))}
        </div>
      </ScrollArea>
    </Box>
  </div>
);
