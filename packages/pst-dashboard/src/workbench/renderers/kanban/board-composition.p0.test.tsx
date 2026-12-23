import { expect, test } from "bun:test";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { renderToStaticMarkup } from "react-dom/server";
import { boardComposition } from "./board-composition";

test("the extension chooses the live board and card part order independently of its source", () => {
  const { children, renderCard } = boardComposition({
    layout: { toolbar: "bottom", card: ["properties", "title", "heading"] },
  });
  const row = { id: "1", title: "Actual title", attributes: {} };
  const card = renderCard!(row, "unused", {
    heading: <i>Header</i>,
    title: <b>{row.title}</b>,
    properties: <span>Tags</span>,
  });
  const html = renderToStaticMarkup(
    <ChakraProvider value={psTheme}>
      {children!({
        toolbar: <header>Actions</header>,
        content: card,
        dialog: <dialog>Draft</dialog>,
      })}
    </ChakraProvider>,
  );
  expect(html).toContain(
    "<span>Tags</span><b>Actual title</b><i>Header</i><header>Actions</header><dialog>Draft</dialog>",
  );
  expect(boardComposition({ hideToolbar: true })).toEqual({ hideToolbar: true });
});
