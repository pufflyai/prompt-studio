import { expect, test } from "bun:test";
import { createWorkbench } from "../../model";
import { createWorkbenchResourcePaletteEntries, WorkbenchResourcePaletteIcon } from "./resource-palette";

test("resource palette presents the provider's status icon, color and accessible label", () => {
  const icon = WorkbenchResourcePaletteIcon({
    icon: "message-circle",
    iconColor: "fg.success",
    iconLabel: "Published",
    indicator: { icon: "loader-circle", color: "fg.info", label: "Session status: in_progress" },
  });
  expect(icon?.props).toMatchObject({
    name: "loader-circle",
    color: "fg.info",
    role: "img",
    "aria-label": "Session status: in_progress",
  });
  expect(WorkbenchResourcePaletteIcon({ icon: "message-circle" })?.props.name).toBe("message-circle");
});

test("resource results keep the owner icon and omit the subtitle", () => {
  const workbench = createWorkbench();
  const [entry] = createWorkbenchResourcePaletteEntries({
    workbench,
    query: "Release",
    onClose() {},
    resources: [
      {
        resource: {
          type: "publication",
          id: "one",
          label: "Release notes",
          icon: "book-open",
          iconColor: "fg.success",
          iconLabel: "Published",
        },
        description: "Published",
        activate() {},
      },
    ],
  });
  expect(entry.description).toBeUndefined();
  const icon = entry.icon as import("react").ReactElement<Parameters<typeof WorkbenchResourcePaletteIcon>[0]>;
  expect(WorkbenchResourcePaletteIcon(icon.props)?.props).toMatchObject({
    name: "book-open",
    color: "fg.success",
    "aria-label": "Published",
    role: "img",
  });
  workbench.dispose();
});

test("palette limits each type after applying live search", async () => {
  const workbench = createWorkbench();
  const resources = ["ticket", "session"].flatMap((type) =>
    Array.from({ length: 32 }, (_, i) => ({
      resource: { type, id: String(i), label: `${type} ${i}` },
      activate() {},
    })),
  );
  const list = (query: string) => createWorkbenchResourcePaletteEntries({ workbench, resources, query, onClose() {} });
  expect(list("")).toHaveLength(40);
  expect(list("")[20]?.label).toBe("session 0");
  expect(list("session 31").map((row) => row.label)).toEqual(["session 31"]);
  await workbench.dispose();
});
