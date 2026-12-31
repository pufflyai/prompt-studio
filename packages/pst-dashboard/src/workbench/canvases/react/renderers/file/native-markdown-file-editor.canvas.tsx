import { frame, variants } from "../../../example-frame";
import * as ManualMarkdownFileEditorExamples from "./manual-markdown-file-editor.examples";
import * as MarkdownFocusExamples from "./markdown-focus.examples";
import * as NativeMarkdownFileEditorExamples from "./native-markdown-file-editor.examples";
import * as RetainedMarkdownExamples from "./retained-markdown.examples";
import * as TicketPageLinksExamples from "./ticket-page-links.examples";

export default { title: "Product/Workbench/Files/Markdown" };

export const Editing = {
  name: "Native Markdown editor",
  ...variants(NativeMarkdownFileEditorExamples.default, {
    Editing: NativeMarkdownFileEditorExamples.Editing,
    Reconnecting: NativeMarkdownFileEditorExamples.Reconnecting,
    "Strict effects": NativeMarkdownFileEditorExamples.StrictEffects,
  }),
};

export const SelectionToolbarWithStrikethrough = {
  name: "Selection toolbar with strikethrough",
  ...frame(
    NativeMarkdownFileEditorExamples.default,
    NativeMarkdownFileEditorExamples.SelectionToolbarWithStrikethrough,
  ),
};

export const ExplicitSave = {
  name: "Explicit save",
  ...frame(ManualMarkdownFileEditorExamples.default, ManualMarkdownFileEditorExamples.ExplicitSave),
};

export const StartTyping = {
  name: "Start typing",
  ...frame(MarkdownFocusExamples.default, MarkdownFocusExamples.StartTyping),
};

export const IndependentScroll = {
  name: "Independent scrolling",
  ...frame(RetainedMarkdownExamples.default, RetainedMarkdownExamples.IndependentScroll),
};

export const InternalLinks = {
  name: "Ticket links",
  ...frame(TicketPageLinksExamples.default, TicketPageLinksExamples.InternalLinks),
};
