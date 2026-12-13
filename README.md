# Pioneer Design

Pioneer app built with TanStack Start for Vue, Nitro, Reka UI, and the published OpenPencil Vue SDK.

Run locally with Node.js 26 and Bun:

```sh
bun install --frozen-lockfile
bun run dev
```

Open http://127.0.0.1:3720. The development service stores designs in `.data/design.pgdata`.
With Pioneer dev credentials in `credential.json`, open the development app from Pioneer to
use workspace identities and profiles.
The installed runtime uses Pioneer App SDK authentication and opens `design.pgdata` in
`APP_DATA`. Both apply pending Drizzle migrations before serving document requests.

Database schemas live in `src/server/db/schema`. After changing a schema, generate the SQL
and Drizzle metadata in `drizzle` with `bun run db:generate --name <change-name>` and commit
them together. To apply the migrations manually to a local database, stop the development service
and run `bun run db:migrate`. The packaged app includes the migration files and a clean PGlite
cluster for initializing an empty data directory.

```sh
bun run typecheck
bun run lint
bun run test:collaboration
bun run test:clipboard
bun run test:editor
bun run playwright install --only-shell chromium
bun run test:browser
bun run build:pioneer
bun run package:pioneer
bun run verify:pioneer
```

The package archive, SHA-256 checksum, and JSON receipt are written to `dist`.
Pushing a `vX.Y.Z` tag that matches `app.json` and `package.json` publishes all
three verified files to GitHub Releases.

Pioneer authenticates the user ID at the application boundary. A new design uses that ID as its
owner, including when an agent creates it. Workspace users can create and edit designs, move
them to the shared trash, and restore them. Only the owner can permanently delete a design in
the trash.

Both the editor WebSocket and the MCP endpoint write the same Yjs document. The current state
and the IDs of users and agents who edited it are stored in PGlite. The app manifest registers
the MCP endpoint for Pioneer. It exposes document management and the native OpenPencil design
tools. Icon tools use the bundled Lucide collection.

The editor and server share the published OpenPencil 0.18.0 SDK, including
`@open-pencil/collab`. Pioneer handles transport, identity, persistence, and locale.
The Vue patch prevents the SDK from reading or writing a separate browser locale.
Selected OpenPencil editor components are organized by feature under `src/components`,
with their theme definitions under `src/theme`. The document session and Pioneer
storage are wired through `src/components/editor`, `src/client`, and `src/server`.
When upgrading, align all OpenPencil versions, review the Vue patch and copied
components, and run typecheck, collaboration tests, and the production build.
Third-party notices are in `licenses`.

## Browser checks

Playwright starts Design on a temporary loopback port without Pioneer. Each run
uses a fresh project copy, PGlite database and preferences. The server reads
dependencies from the checkout and removes the temporary project on shutdown.
Each test opens a new document. The font test serves a local copy of EB Garamond
from the pinned test dependency, so it can check OpenType and font recovery offline.

Pull requests to `main` run the full Chromium suite. Each test title includes
the matching Sheets IDs. Related steps can share a test, so filtering by one
ID also runs the other steps in that test. To filter by ID or run WebKit locally, use

```sh
bun run test:browser --grep CV-02
bun run playwright install webkit
bun run test:browser --browser webkit
```

On Linux, add `--with-deps` to the browser installation command to install
system libraries. Failed runs keep traces and screenshots in `test-results/`.
Use `bun run playwright show-trace <path-to-trace.zip>` to inspect a failure.
See [AGENTS.md](AGENTS.md) for the acceptance and reporting rules.

The lib0 patch lets Yjs freeze the surrounding records in development while
leaving nonempty typed arrays in imported FIG text data intact. The browser
check for TX-08 opens a downloaded checklist through the collaboration server.

## Statuses and collaboration

Choose a section, frame, component, component set or instance to set its status in
Design. Click a status on the canvas to change it. With no selection, open Statuses
to edit the document workflow. Apply records a single undo step, including any
reassigned layers. If someone edits the workflow during a draft, Cancel reloads
the current statuses. The Lint preset, disabled rules and canvas markers are
saved separately for each user.

Hover a page to see who is there. Follow a participant from that list or the
header to share their page, centre point and zoom. Escape, Stop following or
local navigation returns control. View → Multiplayer cursors only affects the
local overlay. The browser tests use two independent connections to the same
document under the local development account.

## Components, libraries and specs

Use View → Publish library to save a revision in this Pioneer installation. In a
second design, open View → Manage libraries, enable the library, then insert
a component from Assets. The source design keeps its publication ID. Consumers
stay on their chosen revision until someone accepts an update. The inspector
can compare and update one instance while keeping its local overrides.

Revisions and catalog entries live under `APP_DATA/libraries`. Include that
directory in backups alongside the design database. Local publishing stays in
Pioneer. The Community button requests the public catalog from
`cloud.openpencil.dev`. Installing a public set downloads and verifies its
revision, then caches it in the same directory. Disabling a library removes its
choices from Assets and keeps existing instances in the design.

Press D and click the canvas to create a spec. Type / in a block to insert
a component or change block type. Edit Markdown opens the live source in
the Code tab. Export Spec bundle downloads a JSON file with Markdown,
resolved tokens, tables and rendered instances in the browser view.

## Code

Select a layer and open **Code** in the inspector. Edit Design JSX or HTML
to update the selected layers. With nothing selected, **Write JSX** starts
a new layer. Wrap multiple roots in a fragment (`<>…</>`). A valid preview
edits the shared design. A syntax error leaves the last valid preview in
place. **Reset** discards the draft and undoes the current code step if it
is still the latest edit. Switching sources starts a new undo step.

Hover an element to highlight the corresponding layer. In Design JSX,
canvas edits update individual attributes while preserving comments and
expressions. Design warnings underline the relevant attributes.

Vue and React are read-only exports. The styling choice is saved per user.
HTML supports CSS and Tailwind. Vue and React also support Tailwind Variants.
**Copy** copies the whole source. The book copies the JSX reference. The
link opens the selection in a new Design view with access to that document.
It contains document, page and layer IDs and carries no credentials.

JSX runs in a fresh QuickJS WebAssembly context with a 32 MiB heap limit
and a 150 ms execution deadline. The context has no browser or network
bindings. The editor validates the returned data before rendering it.
The source limit is 256,000 bytes and the output limit is 2,000,000 bytes.

## Import and export

Use the library folder button or File → Open to import FIG, Pencil, Sketch,
draw.io (including editable PNG and SVG), Mermaid, HTML or Markdown. Each file
creates its own design. For a batch, choose a successful import from the results
or return to the library. File → Open from URL accepts direct public HTTPS links
to FIG archives. The Design server uses IPv4 and sends no credentials or cookies.
Redirects are rejected. Local files cannot resolve neighbouring assets by path.

The limit remains 8 MiB for the input, the FIG compression request and the
converted document individually. The client checks the first FIG page and sends
the original archive. The collaboration service loads the full scene.

Use File → Place for images, SVG, HTML layers or Markdown specs. On the canvas,
drop HTML or graphics to place them, a document to open it, or design tokens
to preview the import. File → Export Selection saves the selection together.
Cmd/Ctrl+Shift+E exports a PNG. The inspector still exports individual layers
in a ZIP. Downloads require a browser or app view that permits file downloads.

## Editor clipboard

Copy, cut and paste use the system clipboard. The Edit menu and the context
menus on the canvas and layer tree share the same commands. On the canvas,
Paste here uses the point where the menu opened. Use Ctrl (⌘ on macOS) with
Shift+R to replace the selection, Alt+C/V to copy or paste properties,
and Shift+C to copy a PNG at 2×.

Use a secure browser context or a Pioneer build with one-time clipboard
permissions for custom Paste commands. Denying a read leaves the document
unchanged. A web fragment first pastes as text with links. Choose Paste as
layers to import its layout while the pasted text is still selected.

Figma can put image references on the clipboard. Design requests missing
images using only the Figma file key and image hashes. The server downloads
publicly accessible images and checks the bytes against the hashes. Private
or expired links leave the layers in place with a warning. Downloads are
limited to 8 MiB per image and 16 MiB of resolved images per paste.
