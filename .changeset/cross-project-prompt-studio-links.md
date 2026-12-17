---
"pstdio": patch
"@pstdio/sdk": patch
---

Open Prompt Studio links to other projects from chat and extension views. Extension views can pass `/projects/…` dashboard paths and `pst://` resource links to `client.navigation.open({ kind: "href" })`; the app switches to the linked project and Back returns to the source.
