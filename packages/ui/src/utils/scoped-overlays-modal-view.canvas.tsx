import { Button, Input, usePopover } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Activity, useId, useState } from "react";
import { ScopedDialog as Dialog, ScopedPopover as Popover } from "./scoped-overlays";
import { Portal, UiScopeActivity, UiScopeProvider, UiScopeRoot } from "./ui-scope";

const PreferenceOptions = (props: { onKeep: () => void }) => {
  const triggerId = useId();
  const popover = usePopover({ ids: { trigger: triggerId } });
  return (
    <Popover.RootProvider value={popover}>
      <Popover.Trigger asChild>
        <Button id={triggerId}>Preference options</Button>
      </Popover.Trigger>
      <Portal>
        <Popover.Positioner>
          <Popover.Content aria-label="Preference options">
            <Popover.Body>
              <Button onClick={props.onKeep}>Keep preference</Button>
            </Popover.Body>
          </Popover.Content>
        </Popover.Positioner>
      </Portal>
    </Popover.RootProvider>
  );
};

const ModalViews = () => {
  const [first, setFirst] = useState(true);
  const [nested, setNested] = useState(false);
  const [choice, setChoice] = useState("No nested choice");
  const [surfaceActive, setSurfaceActive] = useState(true);
  const [rootlessChoice, setRootlessChoice] = useState(false);
  return (
    <UiScopeProvider active>
      <UiScopeRoot>
        <Dialog.Root defaultOpen>
          <Portal>
            <Dialog.Backdrop />
            <Dialog.Positioner>
              <Dialog.Content>
                <Dialog.Header>
                  <Dialog.Title>Retained modal</Dialog.Title>
                </Dialog.Header>
                <Dialog.Body>
                  <div className="pstdio-stack">
                    <div className="pstdio-row">
                      <Button onClick={() => setFirst(true)}>First view</Button>
                      <Button onClick={() => setFirst(false)}>Second view</Button>
                    </div>
                    <UiScopeActivity active={first}>
                      <Activity mode={first ? "visible" : "hidden"}>
                        <div className="pstdio-stack" style={{ alignItems: "start" }}>
                          <Input aria-label="Modal draft" />
                          <Popover.Root>
                            <Popover.Trigger asChild>
                              <Button>Modal options</Button>
                            </Popover.Trigger>
                            <Portal>
                              <Popover.Positioner>
                                <Popover.Content aria-label="Modal options">
                                  <Popover.Body>
                                    <Button onClick={() => setFirst(false)}>Next view from options</Button>
                                  </Popover.Body>
                                </Popover.Content>
                              </Popover.Positioner>
                            </Portal>
                          </Popover.Root>
                          <Dialog.Root open={nested} onOpenChange={(details) => setNested(details.open)}>
                            <Dialog.Trigger asChild>
                              <Button>Open nested modal</Button>
                            </Dialog.Trigger>
                            <Portal>
                              <Dialog.Backdrop />
                              <Dialog.Positioner>
                                <Dialog.Content>
                                  <Dialog.Header>
                                    <Dialog.Title>Nested modal</Dialog.Title>
                                  </Dialog.Header>
                                  <Dialog.Body>
                                    <Popover.Root>
                                      <Popover.Trigger asChild>
                                        <Button>Nested options</Button>
                                      </Popover.Trigger>
                                      <Portal>
                                        <Popover.Positioner>
                                          <Popover.Content aria-label="Nested options">
                                            <Popover.Body>
                                              <Button onClick={() => setChoice("Nested choice kept")}>
                                                Keep nested choice
                                              </Button>
                                            </Popover.Body>
                                          </Popover.Content>
                                        </Popover.Positioner>
                                      </Portal>
                                    </Popover.Root>
                                    <p>{choice}</p>
                                    <Button onClick={() => setNested(false)}>Back to retained modal</Button>
                                  </Dialog.Body>
                                </Dialog.Content>
                              </Dialog.Positioner>
                            </Portal>
                          </Dialog.Root>
                        </div>
                      </Activity>
                    </UiScopeActivity>
                    {!first && <p>Second modal view</p>}
                    <UiScopeProvider active>
                      <PreferenceOptions onKeep={() => setRootlessChoice(true)} />
                    </UiScopeProvider>
                    {rootlessChoice && <p>Preference kept</p>}
                    <Button onClick={() => setSurfaceActive(true)}>Restore nested surface</Button>
                    <UiScopeProvider active={surfaceActive}>
                      <UiScopeRoot>
                        <Activity mode={surfaceActive ? "visible" : "hidden"}>
                          <div className="pstdio-stack" style={{ alignItems: "start" }}>
                            <Popover.Root>
                              <Popover.Trigger asChild>
                                <Button>Surface options</Button>
                              </Popover.Trigger>
                              <Portal>
                                <Popover.Positioner>
                                  <Popover.Content aria-label="Surface options">
                                    <Popover.Body>
                                      <Input aria-label="Surface popup draft" />
                                      <Button onClick={() => setSurfaceActive(false)}>Suspend nested surface</Button>
                                    </Popover.Body>
                                  </Popover.Content>
                                </Popover.Positioner>
                              </Portal>
                            </Popover.Root>
                          </div>
                        </Activity>
                      </UiScopeRoot>
                    </UiScopeProvider>
                  </div>
                </Dialog.Body>
              </Dialog.Content>
            </Dialog.Positioner>
          </Portal>
        </Dialog.Root>
      </UiScopeRoot>
    </UiScopeProvider>
  );
};

export default {
  title: "UI V1/Design system/Components/Overlays/Retained modal views",
  component: ModalViews,
  description: "Views inside a modal own popup visibility; a deeper modal retains its own popup focus owner.",
} satisfies CanvasMeta<typeof ModalViews>;

export const RetainedView: CanvasFrame<typeof ModalViews> = {};
