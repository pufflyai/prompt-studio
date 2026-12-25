import { join } from "node:path";
import { DEFAULT_DATA_TABLE_SETTINGS, savedViewSettingsId } from "@pstdio/sdk/extensions";
import { EMPTY_VIEW_FILTER } from "pst-api-contracts";
import { createDb } from "pst-db";
import { createAssetBytesStorage, createFilesStorageService } from "pst-storage";
import { openStore } from "pstdio-records";
import { preferenceId } from "../core-records/preferences-layout";
import { parseRecordSkill } from "../records-skills/values";

export const skillBody = (name: string) => `# ${name}\n${"東京 ".repeat(160_000)}`;
export const seedCutoverItems = async (
  db: Awaited<ReturnType<typeof createDb>>,
  home: string,
  workbenchId: string,
  extensionId: string,
  name: string,
) => {
  await db.pglite.query(
    `INSERT INTO board_views (id,project_id,extension_id,board_id,title,settings,filter,sort_order,is_default,created_at,updated_at)
       VALUES ($1,$2,$3,'tasks',$4,$5,$6,0,true,now(),now())`,
    [`view-${name}`, workbenchId, extensionId, name, DEFAULT_DATA_TABLE_SETTINGS, EMPTY_VIEW_FILTER],
  );
  await db.pglite.query(
    `INSERT INTO preferences(scope,scope_id,extension_id,key,sync,value,project_id,updated_at)
       VALUES ('project',$1,$2,$3,'team',$4,$1,now()),('project',$1,$2,'shared','team',$4,$1,now()),
       ('project',$1,$2,'personal','personal',$4,$1,now()),('project',$1,$2,'personal-'||$3,'personal',$4,$1,now())`,
    [workbenchId, extensionId, `key-${name}`, JSON.stringify(name)],
  );
  const files = createFilesStorageService(join(home, "storage"));
  const data = Buffer.from(skillBody(name));
  const file = files.writeFile(workbenchId, name, data);
  await db.pglite.query(
    "INSERT INTO skills(id,project_id,name,description,created_at,updated_at) VALUES ($1,$2,$1,'From this device',now(),now())",
    [name, workbenchId],
  );
  await db.pglite.query(
    `INSERT INTO files(id,project_id,owner,path,file_name,file_kind,storage_path,size_bytes,hash,created_at,updated_at)
      VALUES ($1,$2,$3,'SKILL.md','SKILL.md','text',$4,$5,$6,now(),now())`,
    [name, workbenchId, `skill:${name}`, file, data.length, files.computeHash(data)],
  );
};

const extensionId = "pstdio.notes";
export const addPackagedItems = async (home: string, projectId: string, device: string) => {
  const db = await createDb({ path: join(home, "pstdio.db") });
  try {
    await seedCutoverItems(db, home, projectId, extensionId, device);
  } finally {
    await db.close();
  }
};

export const checkPackagedItems = async (home: string, workbenchId: string, device: string) => {
  const store = openStore({ path: join(home, "records", workbenchId, "project.db"), schema: {} });
  try {
    const preference = (key: string) =>
      `core:${preferenceId({ scope: "project", scopeId: workbenchId, extensionId, key })}`;
    const defaultView = `${extensionId}:${savedViewSettingsId(`${extensionId}.view.tasks`, "view")}`;
    const shared = preference("shared");
    if (store.get(shared)?.val.value !== "first" || store.get(defaultView)?.val.defaultViewId !== "view-first")
      throw new Error("The later device replaced the existing default");
    if (
      device === "second" &&
      (store.recoveredItem(shared)?.val.value !== "second" ||
        store.recoveredItem(defaultView)?.val.defaultViewId !== "view-second")
    )
      throw new Error("Missing recovery copy of a conflicting device setting");
    const assets = createAssetBytesStorage(join(home, "storage"));
    for (const name of ["first", "second"]) {
      if (
        store.get(preference(`key-${name}`))?.val.value !== name ||
        store.get(`${extensionId}:view-${name}`)?.val.title !== name
      )
        throw new Error("Missing device preference or view");
      const record = store.get(`pstdio.skill-browser:skill:${name}`);
      const file = parseRecordSkill(record?.val).files["SKILL.md"];
      if (!file || typeof file === "string") throw new Error("Missing project skill file");
      const stream = await assets.open({ workbenchId, extensionId: "pstdio.skill-browser" }, file.$asset);
      if ((await new Response(stream).text()) !== skillBody(name))
        throw new Error("Project skill did not match the source");
    }
  } finally {
    store.close();
  }
};
