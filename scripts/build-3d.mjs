#!/usr/bin/env node
// Export only the reviewed project-local skills. Never copy workspaces or rendered assets.
import { lstat, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { LOCAL_3D_FILES, repositoryRoot, validateRepository } from "./validate-repository.mjs";

await validateRepository();
const root = join(repositoryRoot, ".build", "cineweave-3d");
async function directory(path) {
  await mkdir(path).catch(e => { if (e.code !== "EEXIST") throw e; });
  const stat = await lstat(path);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("Expected regular directory: " + path);
}
await directory(join(repositoryRoot, ".build"));
await directory(root);
for (const file of [...LOCAL_3D_FILES.map(path => ".agents/" + path), "LICENSE"]) {
  const parts = file.split("/");
  let dir = root;
  for (const name of parts.slice(0,-1)) {
    dir = join(dir, name);
    await directory(dir);
  }
  const data = await readFile(join(repositoryRoot, file));
  const out = join(root, file);
  const stat = await lstat(out).catch(e => { if (e.code !== "ENOENT") throw e; });
  if (stat && (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1))
    throw new Error("Expected regular output: " + file);
  await writeFile(out, data);
  if (!(await readFile(out)).equals(data)) throw new Error("Copy mismatch: " + file);
}
console.log("CineWeave 3D project files:", LOCAL_3D_FILES.length, root);
