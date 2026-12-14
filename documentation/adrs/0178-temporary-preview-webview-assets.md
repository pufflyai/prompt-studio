# Temporary delivery of sandboxed webview assets in a Cloud preview

Proposed: 2026-12-14

Status: Proposed, pending a hosted preview run.

## External limitation

The pinned workspace controller applies `frame-ancestors 'none'` to top-level
preview responses. A sandboxed extension frame also has an opaque origin.
Its module requests cannot use the preview session or the API's normal CORS
response through this controller. Chrome reproduced a failed Home import.

## Temporary workaround

Only the disposable project preview marks its dashboard to fetch the runtime,
bundled entry module and styles through the existing same-origin preview grant.
The host loads the runtime as a sandboxed srcdoc and passes modules and styles as data URLs. It never
evaluates guest code. The iframe permissions and capability checks stay in place.
This costs memory and cannot resolve arbitrary relative imports or extra assets
from a data URL. Ordinary dashboard sessions keep the direct asset URLs.

## Removal

Once the controller supports authenticated sandbox frames and their module
requests, verify Home and a second extension in a hosted preview. Remove the
marker, asset conversion helper and conditional frame initialization together.
