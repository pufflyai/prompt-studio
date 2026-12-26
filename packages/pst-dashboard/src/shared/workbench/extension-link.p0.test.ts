import { expect, test } from "bun:test";
import { extensionLinkPath, readExtensionLink } from "./extension-link";

test("an extension's address names its project and extension", () => {
  const path = extensionLinkPath("project two", "@acme/notes");
  expect(readExtensionLink(path)).toEqual({ projectId: "project two", extensionId: "@acme/notes" });
  expect(readExtensionLink("/projects/one/extensions")).toEqual({ projectId: "one" });
});

test("leaves other addresses to pages", () => {
  for (const url of ["/projects/one", "/projects/one/sessions", "/projects/one/extensions/pstdio.home/home"])
    expect(readExtensionLink(url)).toBeUndefined();
  expect(readExtensionLink("/projects/one/extensions/%E0%A4%A")).toBeUndefined();
});
