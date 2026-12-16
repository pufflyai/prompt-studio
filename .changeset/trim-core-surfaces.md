---
"pstdio": minor
"@pstdio/sdk": minor
"@pstdio/ui": minor
---

Remove machine tokens, the notification inbox and concurrency limits. Migrate clients to paginated queries and extension API 0.7. Existing user extensions targeting 0.6.7 keep their manifests and data. Replace calls to removed APIs. The upgrade exports inbox history beside the database and discards machine credentials.
