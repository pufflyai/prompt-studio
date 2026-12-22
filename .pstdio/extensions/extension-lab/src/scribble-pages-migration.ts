import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import type { ScribbleDocument } from "./apps/scribble-data";
import { labKey, legacyChanges, seedRecords } from "./lab-records";
import { scribbleKey, scribblePageFields } from "./scribble-page-record";
import { applyStateChanges } from "./state-changes";
import { documentMarkdown, exampleDefaults } from "./state-defaults";

export const migrateScribblePageRecords = async (storage: ExtensionStorageApi) => {
  const changes = await legacyChanges(storage, "scribble");
  const old = await storage.records.get(labKey(storage, "scribble.pages"));
  if (!changes.length && !old) return;
  const state = applyStateChanges(
    exampleDefaults.scribble,
    changes.sort((a, b) => a.path.length - b.path.length),
  );
  const entries = Object.fromEntries(
    state.documents.map((document, index) => [
      document.id,
      {
        document,
        position: `${(index + 1).toString(16).padStart(8, "0")}1`,
      },
    ]),
  );
  if (old)
    Object.assign(
      entries,
      (old.value.$legacyMap ?? old.value) as unknown as Record<
        string,
        { document: ScribbleDocument; position: string }
      >,
    );
  await seedRecords(
    storage,
    Object.values(entries).map(({ document, position }) => ({
      kind: "scribble.page",
      id: scribbleKey(storage, document.id),
      replace: {
        kind: "scribble.page",
        ...scribblePageFields(
          document,
          position,
          state.contentById[document.id] ?? documentMarkdown(document),
          state.favoriteIds.includes(document.id),
        ),
      },
    })),
  );
};
