import type { ControlValueMap, ExtensionContextBase, ResourceRef } from "@pstdio/sdk/extensions";
import { l10n } from "@pstdio/sdk/extensions";
import { composeView, defineComponentView } from "@pstdio/sdk/extensions/components";
import { writeExampleState } from "../example-state";
import { examplesChanged } from "../state-events";
import { pigeonMessages } from "./pigeon-messages";
import { openPigeonMessage, readPigeon, savePigeon } from "./pigeon-storage";

const emptyDraft = { to: "", subject: "", body: "" };

const sendDraft = async (ctx: ExtensionContextBase, values: ControlValueMap, composer?: ResourceRef) => {
  const [to, subject, body] = [values.to, values.subject, values.body].map((value) => String(value ?? "").trim());
  if (!to || !subject || !body) throw new Error("Enter a recipient, a subject and a message.");
  if (!/^[^\s@]+@[^\s@]+$/.test(to)) throw new Error("Enter a valid email address, such as name@example.com.");
  const id = ctx.storage.ids.create();
  const state = await readPigeon(ctx);
  const sent = [{ id, to, subject, body }, ...state.sent];
  const message = pigeonMessages({ ...state, sent }).find((item) => item.id === id)!;
  await openPigeonMessage(ctx, state, message, { sent, draft: emptyDraft, folder: "Sent", notice: "Message sent" });
  if (composer) await ctx.resources.removed(composer);
};

/** Edits the saved draft, so closing the tab keeps it. The buttons get the current values with the click. */
export const pigeonComposerView = defineComponentView({
  id: "pigeon-composer",
  title: l10n("views.pigeonComposer", "New message"),
  icon: "pen-line",
  presentation: composeView("controls", ({ notice, actions, fields, footer }) => (
    <>
      {notice}
      {actions}
      {fields}
      {footer}
    </>
  )),
  source: {
    refreshEvents: [examplesChanged],
    query: async (ctx) => {
      const { draft } = await readPigeon(ctx);
      return {
        params: [
          { id: "to", name: "To", type: "text", singleLine: true, hideLabel: true, defaultValue: "" },
          { id: "subject", name: "Subject", type: "text", singleLine: true, hideLabel: true, defaultValue: "" },
          { id: "body", name: "Message", type: "text", singleLine: false, hideLabel: true, rows: 16, defaultValue: "" },
          {
            id: "finish",
            name: "Finish",
            type: "actions",
            hideLabel: true,
            options: [
              { id: "send", name: "Send", primary: true },
              { id: "discard", name: "Discard draft" },
            ],
          },
        ],
        values: { ...draft },
      };
    },
    async onValueChange(ctx, { renderer, controlId, value, values }) {
      if (controlId === "finish" && value === "send") return sendDraft(ctx, values, renderer.resource);
      if (controlId === "finish") {
        await savePigeon(ctx, { draft: emptyDraft });
        if (renderer.resource) await ctx.resources.removed(renderer.resource);
        return;
      }
      if (!(controlId in emptyDraft)) throw new Error("Unknown message field");
      await writeExampleState(ctx.storage, "pigeon", [{ path: ["draft", controlId], value: String(value ?? "") }]);
      await ctx.events.emit(examplesChanged, { name: "pigeon" });
    },
  },
});
