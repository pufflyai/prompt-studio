import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { WorkChoices } from "./choices";
import { SetupProvider } from "./provider";

test("shows preinstalled Home and Onboarding before work areas are selected", () => {
  const markup = renderToStaticMarkup(
    <SetupProvider>
      <WorkChoices
        selected={[]}
        installed={["pstdio.home", "pstdio.onboarding", "pstdio.session-browser", "pstdio.skills"]}
        onChange={() => {}}
      />
    </SetupProvider>,
  );
  expect(markup).toContain(">Home</");
  expect(markup).toContain(">Onboarding</");
});

test("previews the published pack membership rather than a built-in work-area list", () => {
  const markup = renderToStaticMarkup(
    <SetupProvider>
      <WorkChoices
        selected={["coding"]}
        installed={[]}
        packs={{ coding: ["alice.review"], planning: [] }}
        choices={{ "alice.review": { name: "Review desk" } }}
        onChange={() => {}}
      />
    </SetupProvider>,
  );
  expect(markup).toContain(">Review desk</");
  expect(markup).not.toContain(">Workspaces</");
});
