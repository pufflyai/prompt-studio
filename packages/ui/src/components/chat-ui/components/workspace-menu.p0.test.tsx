import { expect, test } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import { renderToStaticMarkup } from "react-dom/server";
import { psTheme } from "@/theme";
import type { ChatDeviceOption } from "./device-menu";
import { ChatWorkspaceMenu } from "./workspace-menu";

const render = (devices: ChatDeviceOption[], selectedDeviceId = "") =>
  renderToStaticMarkup(
    <ChakraProvider value={psTheme}>
      <ChatWorkspaceMenu
        device={{ devices, selectedDeviceId, onSelectDevice: () => {} }}
        workspaces={[]}
        selectedWorkspaceId=""
        selectedWorkspaceLabel=""
        onSelectWorkspace={() => {}}
      />
    </ChakraProvider>,
  );

const buttonTag = (markup: string) => markup.match(/<button[^>]*aria-label="Select workspace"[^>]*>/)![0];

test("one device with no workspaces leaves nothing to choose", () => {
  expect(buttonTag(render([{ id: "", name: "This device", current: true }]))).toContain("disabled");
});

test("another device is still a choice when this one has no workspaces", () => {
  const markup = render([
    { id: "", name: "This device", current: true },
    { id: "laptop", name: "Laptop" },
  ]);
  expect(buttonTag(markup)).not.toContain("disabled");
});

test("the workspace button names its device to assistive technology", () => {
  const markup = render(
    [
      { id: "", name: "This device", current: true },
      { id: "laptop", name: "Laptop" },
    ],
    "laptop",
  );
  const describedBy = buttonTag(markup).match(/aria-describedby="([^"]+)"/)![1];
  expect(markup).toContain(`id="${describedBy}" data-testid="session-device"`);
  expect(markup).toMatch(new RegExp(`id="${describedBy}"[^>]*>Laptop<`));
});

test("an offline device and no workspaces leave nothing to choose", () => {
  const markup = render([
    { id: "", name: "This device", current: true },
    { id: "laptop", name: "Laptop", disabled: true },
  ]);
  expect(buttonTag(markup)).toContain("disabled");
});
