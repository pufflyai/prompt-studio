import { expect, test } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import { renderToStaticMarkup } from "react-dom/server";
import { psTheme } from "@/theme";
import { AlertMessage } from "./alert";
import { ErrorFallback } from "./error-boundary";

test("a failed view keeps its error and recovery actions while transient errors can be dismissed", () => {
  const render = (content: React.ReactNode) =>
    renderToStaticMarkup(<ChakraProvider value={psTheme}>{content}</ChakraProvider>);
  const fallback = render(<ErrorFallback error={new Error("Offline")} onReset={() => {}} />);
  expect(fallback).toContain("Offline");
  expect(fallback).toContain("Try again");
  expect(fallback).toContain('aria-label="Copy error message"');
  expect(fallback.includes('aria-label="Dismiss"')).toBe(false);
  expect(render(<AlertMessage status="error" title="Offline" />)).toContain('aria-label="Dismiss"');
});
