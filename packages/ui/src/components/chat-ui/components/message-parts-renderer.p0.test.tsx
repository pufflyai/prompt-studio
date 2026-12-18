import { expect, test } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import { renderToStaticMarkup } from "react-dom/server";
import { psTheme } from "@/theme";
import { MessagePartsRenderer } from "./message-parts-renderer";

test("an attached image opens in the image viewer instead of the link handler", () => {
  const html = renderToStaticMarkup(
    <ChakraProvider value={psTheme}>
      <MessagePartsRenderer
        message={{
          id: "attachments",
          role: "user",
          parts: [
            { type: "file", url: "blob:http://localhost/photo", filename: "photo.png", mediaType: "image/png" },
            { type: "file", url: "blob:http://localhost/notes", filename: "notes.pdf", mediaType: "application/pdf" },
          ],
        }}
      />
    </ChakraProvider>,
  );
  const trigger = html.match(/<button[^>]*aria-label="View photo.png"[^>]*>/)?.[0];
  expect(trigger).toContain('aria-haspopup="dialog"');
  expect(html).not.toContain('aria-label="View notes.pdf"');
});
