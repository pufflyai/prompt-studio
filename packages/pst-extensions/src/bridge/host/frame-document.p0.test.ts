import { expect, test } from "bun:test";
import { createFrameDocument } from "./frame-document";

const frameWindow = () => ({}) as Window;

test("a frame that loads a second document in the same window has lost its runtime", () => {
  const window = frameWindow();
  const document = createFrameDocument(window);
  expect(document.replacedOnLoad(window)).toBe(false);
  expect(document.replacedOnLoad(window)).toBe(true);
});

test("a new browsing context replaces the runtime before it has loaded", () => {
  expect(createFrameDocument(frameWindow()).replacedOnLoad(frameWindow())).toBe(true);
});
