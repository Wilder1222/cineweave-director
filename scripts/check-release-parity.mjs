#!/usr/bin/env node
// Read-only. Only the source reader executes. Matching bytes establish parity
// without executing an arbitrary script from a user-supplied cache path.
import { createHash } from "node:crypto";
import { readFile, readdir, lstat, realpath } from "node:fs/promises";
import { resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { readStyleCards, recommendStyles } from "../skills/cineweave-director/scripts/read-style-card.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const skill = "skills/cineweave-director";
const sha = raw => createHash("sha256").update(raw).digest("hex");
const read = async path => JSON.parse(await readFile(path, "utf8"));
const version = (await read(resolve(root,"package.json"))).version;
const options = process.argv.slice(2);
if (options.some(a => !a.startsWith("--installed=") && a !== "--release")) throw Error("Expected --installed=<plugin root> or --release");
const installation = options.find(a => a.startsWith("--installed="))?.slice(12);
const release = options.includes("--release");
const results = [], failures = [];
const bundle = resolve(root,".build/cineweave-director");
async function manifest(folder, prefix="") {
  const files = [];
  for (const entry of await readdir(resolve(folder,prefix),{withFileTypes:true})) {
    const key = prefix + entry.name;
    if (entry.isDirectory()) files.push(...await manifest(folder,key+"/"));
    else if (entry.isFile()) files.push(key);
    else throw Error("Unexpected link or special file: " + key);
  }
  return files.sort();
}
async function verify(name, directory, expected) {
  try {
    if(name==="installed") {
      const actual=await realpath(directory);
      for (const base of [root,bundle]) {
        const original=await realpath(base);
        if (!relative(original,actual)) throw Error("Installation aliases source or bundle");
        for (const surface of ["skills",".codex-plugin"]) {
          const path=resolve(actual,surface);
          if (!(await lstat(path)).isDirectory() || !relative(await realpath(resolve(original,surface)),await realpath(path)))
            throw Error("Installation uses a shared or linked surface: "+surface);
        }
      }
    }
    const info = await read(resolve(directory,".codex-plugin/plugin.json"));
    // A Git marketplace install also includes tests, development files and .git.
    // Compare only the distributed surfaces there. Bundle inventory stays strict.
    const files = name === "source" ? expected : name === "installed"
      ? ["LICENSE", ...await manifest(directory,".codex-plugin/"), ...await manifest(directory,"skills/")].sort()
      : await manifest(directory);
    const differences = expected.filter(p=>!files.includes(p)).concat(files.filter(p=>!expected.includes(p)));
    const hashes = [];
    for (const path of files) {
      const file=resolve(directory,path);
      if (!(await lstat(file)).isFile()) throw Error("Expected regular file: "+path);
      hashes.push([path,sha(await readFile(file))]);
    }
    const digest = sha(JSON.stringify(hashes));
    const skillRoot = resolve(directory,skill);
    const row = {name, version:info.version, files:files.length, digest, differences};
    results.push(row);
    if (info.version!==version || differences.length || digest!==results[0].digest) {
      failures.push(name+" differs from source");
      return;
    }
    row.lookup = (await readStyleCards(["CG11","HW01"],{skillRoot})).map(c=>c.id);
    row.match = (await recommendStyles("都市爱情 前任 递伞",{medium:"真人",skillRoot}))[0]?.id;
    if (row.match!=="KR01" || row.lookup.join(",")!=="CG11,HW01") failures.push(name+" failed style probes");
  } catch (e) { failures.push(name+": "+e.message); }
}
const expected = [".codex-plugin/plugin.json","LICENSE",...await manifest(root,"skills/")].sort();
await verify("source",root,expected);
await verify("bundle",bundle,expected);
if (installation) await verify("installed",resolve(installation),expected);
if (release) {
  if (!installation) failures.push("Release requires an explicit installed plugin path");
  const git=(...args)=>execFileSync("git",args,{cwd:root,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
  if (git("status","--porcelain","--untracked-files=all")) failures.push("Uncommitted or untracked files");
  if (!git("tag","--points-at","HEAD").split("\n").includes("v"+version)) failures.push("HEAD lacks matching version tag");
}
console.log(JSON.stringify({version,release,installationChecked:results.some(row=>row.name==="installed"),results,failures},null,2));
if (failures.length) process.exitCode=1;
