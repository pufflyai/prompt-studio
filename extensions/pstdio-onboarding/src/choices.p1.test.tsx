import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { WorkChoices } from "./choices";
import { previewExtensions, previewPacks } from "./preview-inventory";
import { SetupProvider } from "./provider";
import type { OnboardingWorkArea } from "./types";

const render = (selected: OnboardingWorkArea[]) => {
  const extensions = previewExtensions
    .filter(({ installName }) =>
      ["home", "session-browser", "onboarding", "skills", "pstdio-terminal", "workspaces"].includes(installName),
    )
    .map((extension) => ({
      ...extension,
      enabled: !["pstdio-terminal", "workspaces"].includes(extension.installName),
    }));
  return renderToStaticMarkup(
    <SetupProvider>
      <WorkChoices
        selected={selected}
        inventory={{ extensions, marketplace: previewExtensions }}
        packs={previewPacks}
        onChange={() => {}}
      />
    </SetupProvider>,
  );
};

const rows = (markup: string, label: string) => {
  const section = markup.match(new RegExp(`<section[^>]*aria-label="${label}"[^>]*>(.*?)</section>`));
  return section?.[1]?.match(/>[^<>]+<\/p>/g);
};

test("distinguishes selected tools from installed and available extensions", () => {
  const planning = render(["planning"]);
  expect(rows(planning, "Extensions to add to this project")).toContain(">Notes</p>");
  expect(rows(planning, "Extensions to add to this project")).not.toContain(">Terminal</p>");
  expect(rows(planning, "Installed extensions")).toEqual(expect.arrayContaining([">Terminal</p>", ">Workspaces</p>"]));
  expect(rows(planning, "Available extensions")).toContain(">Artifacts</p>");
  expect(rows(planning, "Available extensions")).not.toContain(">Terminal</p>");
  expect(rows(planning, "Available extensions")).not.toContain(">Notes</p>");

  const coding = render(["coding"]);
  expect(rows(coding, "Extensions to add to this project")).toEqual(
    expect.arrayContaining([">Terminal</p>", ">Workspaces</p>"]),
  );
  expect(rows(coding, "Installed extensions")).not.toContain(">Terminal</p>");
  for (const tool of ["Notes", "Artifacts", "Skill Browser"]) {
    expect(rows(coding, "Extensions to add to this project")).not.toContain(`>${tool}</p>`);
    expect(rows(coding, "Available extensions")).toContain(`>${tool}</p>`);
  }
});

test("shows the project defaults with no work areas selected", () => {
  const markup = render([]);
  expect(rows(markup, "Extensions to add to this project")).toEqual(
    expect.arrayContaining([">Home</p>", ">Sessions</p>", ">Onboarding</p>", ">Prompt Studio Skills</p>"]),
  );
  expect(rows(markup, "Installed extensions")).not.toContain(">Home</p>");
  expect(rows(markup, "Installed extensions")).toContain(">Terminal</p>");
  expect(rows(markup, "Extensions to add to this project")).toContain(">Themes</p>");
  expect(rows(markup, "Available extensions")).not.toContain(">Themes</p>");
  expect(rows(markup, "Available extensions")).toContain(">Notes</p>");
});

test("previews an independent publisher's pack member from published metadata", () => {
  const markup = renderToStaticMarkup(
    <SetupProvider>
      <WorkChoices
        selected={["coding"]}
        inventory={{
          extensions: [],
          marketplace: [{ installName: "alice.review", extensionId: "alice.review", displayName: "Review desk" }],
        }}
        packs={{ coding: ["alice.review"], planning: [] }}
        onChange={() => {}}
      />
    </SetupProvider>,
  );
  expect(rows(markup, "Extensions to add to this project")).toContain(">Review desk</p>");
  expect(rows(markup, "Extensions to add to this project")).not.toContain(">Workspaces</p>");
});
