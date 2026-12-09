import * as Y from "yjs";

/** Core's synced description of a cloud project. A new device reads it before the project exists there. */
export const projectInfoDocumentId = "project-info";

export interface ProjectInfo {
  name?: string;
  /** The `origin` remote of the project's folder. A new device offers to clone it. */
  gitRemote?: string;
  /** Serialized project workbench configuration. Kept opaque to the sync transport. */
  composition?: string;
  /** Encrypted inventory of project data owners, including tools unavailable on this device. */
  dataOwners?: string[];
  /** A project created by a client that announces owners from its first save. */
  dataOwnerInventoryComplete?: true;
}

const info = (document: Y.Doc) => document.getMap<string>("project");
const owners = (document: Y.Doc) => document.getMap<boolean>("data-owners");

export const readProjectInfo = (document: Y.Doc) => {
  const map = info(document);
  const composition = map.get("composition");
  const dataOwners = [...owners(document).keys()].sort();
  return {
    name: map.get("name"),
    gitRemote: map.get("gitRemote"),
    ...(composition === undefined ? {} : { composition }),
    ...(dataOwners.length ? { dataOwners } : {}),
    ...(map.get("data-owner-inventory") === "1" && { dataOwnerInventoryComplete: true as const }),
  } satisfies ProjectInfo;
};

export const writeProjectInfo = (document: Y.Doc, next: ProjectInfo) => {
  const map = info(document);
  document.transact(() => {
    for (const key of ["name", "gitRemote", "composition"] as const) {
      const value = next[key];
      if (value === undefined) continue;
      if (map.get(key) !== value) map.set(key, value);
    }
    if (next.dataOwnerInventoryComplete && map.get("data-owner-inventory") !== "1")
      map.set("data-owner-inventory", "1");
    if (next.dataOwners?.length) {
      const inventory = owners(document);
      for (const id of next.dataOwners) if (!inventory.has(id)) inventory.set(id, true);
    }
  });
};

/** The whole document as one update, so a device can keep the history it downloaded, not only the values. */
export const projectInfoState = (document: Y.Doc) => Y.encodeStateAsUpdate(document);
