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
The host loads the runtime as a sandboxed srcdoc and passes modules and
styles as data URLs. Only the guest imports the script, using a temporary
object URL so an error stack cannot repeat the entire bundle in every frame.
The preview builds each view as a single module. It embeds imported images as
data URLs in that module so that a view can resolve them against `import.meta.url`.
This duplicates image bytes across views that share them. It groups shared dashboard
scripts and queues fetches to leave capacity on the workspace relay. The iframe permissions and capability checks stay in place.
This costs memory and cannot resolve arbitrary relative imports or extra assets
from a data or object URL. Ordinary dashboard sessions keep the direct asset URLs.

## Removal

Once the controller supports authenticated sandbox frames and their module
requests, verify Home and a second extension in a hosted preview. Remove the
marker, asset conversion helpers, preview image embedding and conditional frame initialization together.
