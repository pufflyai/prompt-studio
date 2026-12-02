---
"pstdio": patch
"@pstdio/sdk": patch
---

Opening a Cloud project on another device asks where its files go. Download (or Open, for a project that already downloaded) creates that folder, suggested as `~/Projects/<name>`, and restores another device's folder copy there, or clones the project's git remote, or starts it empty. `account.downloadCloudProject(id, { folder })` takes the same choice.
