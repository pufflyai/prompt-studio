# Temporary delivery of sandboxed webview assets in a Cloud preview

Proposed: 2026-12-14

Status: Superseded by scoped preview frames. Deployment requires a controller with frame support.

## Why the workaround failed

The original controller denied framing on every top-level preview response.
The sandbox has an opaque origin, so its module imports cannot use the parent
session cookie. Fetching the document, scripts and styles in the parent and
passing them as inline data preserved isolation but lost the module base URL.
Marmalade could fetch its script and still fail to resolve its artwork.
Embedding images would leave relative script imports and CSS files broken.

## Replacement

The authenticated dashboard requests a read-only controller path for one
signed webview. The controller checks the preview grant and the API checks
the webview signature. The guest navigates to the runtime document and loads
ordinary ES modules. Stylesheet redirects stay under the same path so fonts,
images and split chunks resolve from their actual locations.

Keep preview URLs out of logs. Deploy the pinned controller before using
this checkout for Cloud previews. See the [Cloud deployment guide](../../infra/helm/README.md).
