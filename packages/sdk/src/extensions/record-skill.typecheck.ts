import { packageAsset } from "pstdio-api-contracts/extension-kernel";
import { defineSkill } from "./define-contribution";
import { defineExtension } from "./define-extension";

const dynamic = defineSkill({ id: "project-skills", from: { records: { kind: "skill" } } });
const packaged = defineSkill({ id: "review", title: "Review", source: packageAsset("./review", import.meta.url) });
defineExtension({ skills: [dynamic, packaged], storage: { kinds: { skill: { indexes: [{ equality: ["name"] }] } } } });

// @ts-expect-error A skill has one source of truth.
defineSkill({
  id: "mixed",
  title: "Mixed",
  source: packageAsset("./review", import.meta.url),
  from: { records: { kind: "skill" } },
});
// @ts-expect-error Records catalog declarations require the owner's storage kind.
defineSkill({ id: "missing-kind", from: { records: {} } });
// @ts-expect-error Static package skills retain their title.
defineSkill({ id: "missing-title", source: packageAsset("./review", import.meta.url) });
