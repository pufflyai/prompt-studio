# Inert webview first-paint snapshots

Proposed: 2026-12-10

Status: Accepted after independent security review of `41ce5221816eae5ece453a1172a9b17d133b1e48`; evidence is recorded in PS-1478 Activity `c63dea0161aa82445a0d131f618cf67f663e7270ebc03734cfb59c06fdb3e5a7`. Performance qualification remains a separate release condition.

## Decision

Cache visible presentation separately from live authority (RB 1.A.3, RB 11.A.1).
The guest captures bounded text runs and rectangles after a fresh query paint.
It never sends HTML, input values, editable text, URLs, scripts, or stylesheets.
The host validates the structured payload and constructs HTML from escaped text,
finite geometry and allowlisted color/font values. No guest-provided HTML is parsed.

The host shows the result in an iframe with `sandbox=""`, no permission grants,
no bridge, and CSP `default-src 'none'; style-src 'unsafe-inline'; base-uri 'none';
form-action 'none'`. Only host-created inline style declarations are allowed.
No element can navigate, submit, execute code, or initiate a subresource request.
The snapshot is inert and hidden from assistive technology; the loading surface
owns interaction until the live view reports useful content. A useful live query paint removes
it; loading-only DOM cannot dismiss it. Capture generations fence queued bridge
messages across project, account, resource, locale and theme changes. Snapshots never authorize commands or establish query freshness.

## Retention and invalidation

IndexedDB is scoped to the browser origin and a stable browser presentation identity
that survives runtime browser-secret rotation (ADR 0178). Keys include project, account, view, immutable module URL,
resource, page parameters, theme and viewport. Different revisions do not reuse
snapshots. Project deletion clears its values. Account/project authority retirement rotates
the presentation namespace and fences all writers issued by the previous owner;
delayed writes remain unreachable, including across windows. Normal pruning bounds
and expires old namespaces.
Cache limits are 10 projects, 16 MiB total, 2 MiB per value and seven days; all
presentation namespaces within that browser origin share the disk bound. Storage errors fall back to live loading.

## Review conditions

Independently verify sandbox flags, CSP, payload bounds and escaping, network
isolation, account/project/revision separation, late hydration, and retirement.
Record the review evidence in PS-1478 before changing this status to Accepted.

## Limitations

Snapshots contain project text visible in this browser session. They are local
presentation caches, not encrypted storage. Form and editable content is excluded.
Images, custom fonts, canvas and video are omitted. Fresh data remains bounded by
runtime availability; cached presentation does not imply a successful backend read.
