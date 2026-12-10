import { expect, test } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import { renderWithFocus } from "@/test-utils/keyboard";
import { psTheme } from "@/theme";
import { QuestionPromptControls } from "./chat-input-question-prompt";

const questionPrompt = {
  questions: [
    { id: "scope", question: "Which scope?", options: [{ label: "All" }, { label: "Some" }] },
    { id: "when", question: "When?", options: [{ label: "Now" }, { label: "Later" }] },
    { id: "who", question: "Who reviews?", options: [{ label: "Me" }] },
  ],
};

test("question steps are one Tab stop whose arrows show the neighbouring step", async () => {
  const view = await renderWithFocus(
    <ChakraProvider value={psTheme}>
      <QuestionPromptControls
        isEditable
        questionPrompt={questionPrompt}
        selectedOptionsByQuestion={{}}
        customAnswersByQuestion={{}}
        onToggleOption={() => undefined}
        onToggleOther={() => undefined}
        onCustomAnswerChange={() => undefined}
      />
    </ChakraProvider>,
  );
  const selected = () =>
    view
      .byRole("tab")
      .filter((tab) => tab.props["aria-selected"])
      .map((tab) => tab.props["aria-label"]);
  try {
    expect(view.tabStops("tab")).toEqual(["Which scope? (not answered)"]);
    await view.press("Which scope? (not answered)", "ArrowRight");
    expect(selected()).toEqual(["When? (not answered)"]);
    expect(view.tabStops("tab")).toEqual(["When? (not answered)"]);
    await view.press("When? (not answered)", "End");
    expect(selected()).toEqual(["Who reviews? (not answered)"]);
    await view.press("Who reviews? (not answered)", "ArrowRight");
    expect(selected()).toEqual(["Which scope? (not answered)"]);
  } finally {
    await view.unmount();
  }
});
