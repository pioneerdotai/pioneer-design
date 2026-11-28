import { createReadStream } from "node:fs";
import { createHash } from "node:crypto";
import { lstat, readFile, readdir } from "node:fs/promises";
import { join, relative, sep } from "node:path";

export async function sha256(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

export async function filesUnder(directory) {
  const result = [];
  async function visit(current) {
    for (const entry of (await readdir(current)).sort()) {
      const path = join(current, entry);
      const info = await lstat(path);
      if (info.isSymbolicLink()) {
        throw new Error(`Unmaterialized symlink in package: ${path}`);
      }
      if (info.isDirectory()) await visit(path);
      else if (info.isFile()) result.push(path);
      else throw new Error(`Special file in package: ${path}`);
    }
  }
  await visit(directory);
  return result;
}

export async function fileIndex(directory) {
  const entries = [];
  for (const path of await filesUnder(directory)) {
    const info = await lstat(path);
    entries.push({
      path: relative(directory, path).split(sep).join("/"),
      size: info.size,
      mode: info.mode & 0o777,
      sha256: createHash("sha256")
        .update(await readFile(path))
        .digest("hex"),
    });
  }
  return entries;
}
