import { expect, mock, test } from "bun:test";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import type { ReactNode } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { MarkdownLinkOpenerContext } from "../../markdown-link-opener-context";

// Tooltips need a DOM document; the popover link is the behavior under test.
mock.module("@/components/primitives/tooltip", () => ({ Tooltip: (props: { children: ReactNode }) => props.children }));
const { LinkEditorContent } = await import("./link-editor-content");

const canvasLink = "/projects/project-1/extensions/pstdio.canvas/canvases/design?resource=abc";

const renderPopover = async (href: string, opener: (href: string) => boolean) => {
  const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  let renderer: ReactTestRenderer | undefined;
  await act(async () => {
    renderer = create(
      <ChakraProvider value={defaultSystem}>
        <MarkdownLinkOpenerContext.Provider value={opener}>
          <LinkEditorContent
            isActive
            isLinkEditMode={false}
            editedLinkUrl=""
            editedLinkUrlIsValid
            linkUrl={href}
            href={href}
            inputRef={{ current: null }}
            onEditedLinkUrlChange={() => {}}
            onInputKeyDown={() => {}}
            onClose={() => {}}
            onSubmit={() => {}}
            onEdit={() => {}}
            onRemove={() => {}}
          />
        </MarkdownLinkOpenerContext.Provider>
      </ChakraProvider>,
    );
  });
  const anchor = renderer!.root.find((node) => node.type === "a" && node.props.href === href);
  const activate = (handler: "onClick" | "onAuxClick", button = 0) => {
    let prevented = false;
    anchor.props[handler]({ button, preventDefault: () => (prevented = true) });
    return prevented;
  };
  return {
    activate,
    dispose: async () => {
      await act(async () => renderer?.unmount());
      environment.IS_REACT_ACT_ENVIRONMENT = previous;
    },
  };
};

test("the link popover opens an internal page link in the host instead of a browser tab", async () => {
  const opened: string[] = [];
  const popover = await renderPopover(canvasLink, (href) => opened.push(href) > 0);
  expect(popover.activate("onClick")).toBe(true);
  expect(popover.activate("onAuxClick", 1)).toBe(true);
  expect(opened).toEqual([canvasLink, canvasLink]);
  await popover.dispose();
});

test("the link popover leaves links the host does not claim to the browser", async () => {
  const popover = await renderPopover("https://example.com/", () => false);
  expect(popover.activate("onClick")).toBe(false);
  expect(popover.activate("onAuxClick", 1)).toBe(false);
  await popover.dispose();
});
