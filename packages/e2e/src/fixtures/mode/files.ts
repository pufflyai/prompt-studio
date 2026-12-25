import type { ExtensionBlobsApi } from "@pstdio/sdk/extensions";
import { modeFixture } from "./mode";

// The shipping browser host predates Records. Keep the same mode, chat and reload journey.
const findDraft = async (files: ExtensionBlobsApi, key: string) =>
  (await files.list()).find((file) => file.name === key);

export default modeFixture({
  async loadDraft({ storage: { files } }, { draftKey }) {
    const file = await findDraft(files, draftKey);
    return file
      ? JSON.parse(new TextDecoder().decode(await files.getBytes(file.id)))
      : { text: "", attachments: [], values: {} };
  },
  async saveDraft({ storage: { files } }, { draftKey, draft }) {
    const file = await findDraft(files, draftKey);
    const input = { name: draftKey, data: new TextEncoder().encode(JSON.stringify(draft)) };
    if (file) await files.update(file.id, input);
    else await files.put(input);
  },
});
