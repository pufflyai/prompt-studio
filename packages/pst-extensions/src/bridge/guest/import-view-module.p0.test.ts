import { expect, test } from "bun:test";
import { importViewModule } from "./import-view-module";

const previewModule = (source: string) => `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;

test("preview views execute as modules and release the temporary URL", async () => {
  const view = await importViewModule(previewModule('export default "hello"; export const url = import.meta.url;'));
  expect(view.default).toBe("hello");
  const objectUrl = view.url.slice(view.url.indexOf("blob:"));
  expect(objectUrl).toStartWith("blob:");
  expect(await fetch(objectUrl).catch(() => null)).toBeNull();
});

test("preview import errors exclude the bundled source from their stack", async () => {
  const url = previewModule('throw new Error("failed view")');
  const error = await importViewModule(url).catch((cause) => cause);
  expect(error.message).toBe("failed view");
  expect(error.stack).not.toContain(url);
});
