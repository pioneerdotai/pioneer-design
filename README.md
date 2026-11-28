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
bun run test:collaboration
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

`vendor/open-pencil-collab` contains the collaboration source from OpenPencil
[v0.17.0](https://github.com/open-pencil/open-pencil/tree/v0.17.0/packages/collab).
Its runtime dependencies are pinned to the published packages used by this app.

The editor uses the OpenPencil 0.17.0 SDK and theme packages. Selected components from the same
release are organized by feature under `src/components`, with their theme definitions under
`src/theme`. The document session and Pioneer storage are wired through `src/components/editor`,
`src/client`, and `src/server`. To update OpenPencil, align the SDK versions and review the
corresponding editor components at that release. Third-party notices are in `licenses`.
