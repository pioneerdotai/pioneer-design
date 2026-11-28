import {
  cp,
  mkdir,
  readFile,
  writeFile,
  stat,
  rm,
} from "node:fs/promises";
import { resolve, join, dirname, relative } from "node:path";
import { execFileSync } from "node:child_process";
import { PGlite } from "@electric-sql/pglite";
import { fileIndex, sha256 } from "./files.mjs";
const root = process.cwd();
const manifest = JSON.parse(await readFile("app.json", "utf8"));
const output = resolve("dist", `design-${manifest.version}`);
// Pioneer installs the full runtime.cwd subtree and only declared paths outside it.
const runtime = join(output, manifest.runtime.cwd);
await rm(output, { recursive: true, force: true });
await mkdir(runtime, { recursive: true });
for (const name of [".output", "drizzle"])
  await cp(name, join(runtime, name), {
    recursive: true,
    dereference: true,
    filter: (p) => {
      if (/(?:^|\/)node_modules\/(?:playwright(?:-core)?|@playwright)(?:\/|$)/.test(p))
        throw new Error("Playwright is test-only. Rebuild the Design runtime before packaging.");
      return !p.includes("/node_modules/") || !p.includes("/.cache/");
    },
  });
await cp("licenses", join(runtime, "licenses"), { recursive: true });
await cp("vendor/open-pencil-collab/LICENSE", join(runtime, "licenses/OpenPencil-Collab.txt"));
await mkdir(join(runtime, "packaging"));
await cp("packaging/start.mjs", join(runtime, "packaging/start.mjs"));
await cp("assets", join(output, "assets"), { recursive: true });
await cp(".mcp.json", join(output, ".mcp.json"));
await cp("app.json", join(output, "app.json"));

// Build a clean cluster with the same PGlite release as the packaged server.
// The guest can copy it without running a second WASM instance for initdb.
const template = await PGlite.create(join(runtime, "postgres-template"));
await template.close();

await writeFile(
  join(runtime, "files.json"),
  JSON.stringify(await fileIndex(output), null, 2) + "\n",
);
const archive = output + ".tar.gz";
execFileSync("tar", [
  "-czf",
  archive,
  "-C",
  dirname(output),
  output.split("/").pop(),
], { env: { ...process.env, COPYFILE_DISABLE: "1" } });
const archiveBytes = (await stat(archive)).size,
  files = await fileIndex(output),
  expandedBytes = files.reduce((sum, f) => sum + f.size, 0),
  largestEntryBytes = Math.max(...files.map((f) => f.size));
const receipt = {
  version: manifest.version,
  archive: relative(root, archive),
  sha256: await sha256(archive),
  archiveBytes,
  expandedBytes,
  largestEntryBytes,
  fileCount: files.length,
  gatewayCurrentLimits: {
    archiveBytes: 64 * 1024 * 1024,
    expandedBytes: 256 * 1024 * 1024,
    entryBytes: 64 * 1024 * 1024,
  },
  requiresGatewayLimitUpdate:
    archiveBytes > 64 * 1024 * 1024 ||
    expandedBytes > 256 * 1024 * 1024 ||
    largestEntryBytes > 64 * 1024 * 1024,
};
await writeFile(archive + ".json", JSON.stringify(receipt, null, 2) + "\n");
await writeFile(
  archive + ".sha256",
  receipt.sha256 + "  " + archive.split("/").pop() + "\n",
);
console.log(JSON.stringify(receipt, null, 2));
