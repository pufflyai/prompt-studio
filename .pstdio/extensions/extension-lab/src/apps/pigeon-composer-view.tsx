import type { ControlValueMap, ExtensionContextBase, ResourceRef } from "@pstdio/sdk/extensions";
import { defineView, l10n } from "@pstdio/sdk/extensions";
import { Controls } from "@pstdio/sdk/extensions/components";
import { writeExampleState } from "../example-state";
import { examplesChanged } from "../state-events";
import { pigeonMessages } from "./pigeon-messages";
import { openPigeonMessage, readPigeon, savePigeon } from "./pigeon-storage";

const emptyDraft = { to: "", subject: "", body: "" };

// Mail keeps its recipients as one line of text, and the To field shows each address on its own.
const splitAddresses = (to: string) => to.split(/[\s,;]+/).filter(Boolean);
const joinAddresses = (addresses: string[]) => addresses.join(", ");

const sendDraft = async (ctx: ExtensionContextBase, values: ControlValueMap, composer?: ResourceRef) => {
  const [subject, body] = [values.subject, values.body].map((value) => String(value ?? "").trim());
  const recipients = Array.isArray(values.to) ? values.to.map(String) : [];
  if (!recipients.length || !subject || !body) throw new Error("Enter a recipient, a subject and a message.");
  const invalid = recipients.find((address) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address));
  if (invalid) throw new Error(`"${invalid}" is not an email address. Use one such as name@example.com.`);
  const to = joinAddresses(recipients);
  const id = ctx.storage.ids.create();
  const state = await readPigeon(ctx);
  const sent = [{ id, to, subject, body }, ...state.sent];
  const message = pigeonMessages({ ...state, sent }).find((item) => item.id === id)!;
  await openPigeonMessage(ctx, state, message, { sent, draft: emptyDraft, folder: "Sent", notice: "Message sent" });
  if (composer) await ctx.resources.removed(composer);
};

/** Edits the saved draft, so closing the tab keeps it. The buttons get the current values with the click. */
export const pigeonComposerView = defineView({
  id: "pigeon-composer",
  title: l10n("views.pigeonComposer", "New message"),
  icon: "pen-line",
  body: {
    kind: "composed",
    render: () => (
      <Controls
        refreshEvents={[examplesChanged]}
        query={async (ctx) => {
          const { draft } = await readPigeon(ctx);
          return {
            params: [
              {
                id: "to",
                name: "To",
                type: "tokens",
                format: "email",
                placeholder: "To",
                hideLabel: true,
                defaultValue: [],
              },
              { id: "subject", name: "Subject", type: "text", singleLine: true, hideLabel: true, defaultValue: "" },
              {
                id: "body",
                name: "Message",
                type: "text",
                singleLine: false,
                hideLabel: true,
                rows: 16,
                defaultValue: "",
              },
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
            values: { ...draft, to: splitAddresses(draft.to) },
          };
        }}
        onValueChange={async (ctx, { renderer, controlId, value, values }) => {
          if (controlId === "finish" && value === "send") return sendDraft(ctx, values, renderer.resource);
          if (controlId === "finish") {
            await savePigeon(ctx, { draft: emptyDraft });
            if (renderer.resource) await ctx.resources.removed(renderer.resource);
            return;
          }
          if (!(controlId in emptyDraft)) throw new Error("Unknown message field");
          const text = Array.isArray(value) ? joinAddresses(value.map(String)) : String(value ?? "");
          await writeExampleState(ctx.storage, "pigeon", [{ path: ["draft", controlId], value: text }]);
          await ctx.events.emit(examplesChanged, { name: "pigeon" });
        }}
      />
    ),
  },
});
