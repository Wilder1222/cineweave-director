#!/usr/bin/env node
// Plan and grade real host traces without invoking a model or collecting credentials.
import { readFile, readdir } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";

const raw = await readFile(new URL("../tests/evaluations/astra-6.3-model-evals.json",import.meta.url),"utf8");
const workflow = await readFile(new URL("../tests/evaluations/creative-handoff-cases.json",import.meta.url),"utf8");
export const suite = JSON.parse(raw);
suite.cases.push(...JSON.parse(workflow));
export const fingerprint = createHash("sha256").update(raw).update("\0").update(workflow).digest("hex");
const sha = data => createHash("sha256").update(data).digest("hex");
const root = new URL("../",import.meta.url);
const read = path => readFile(new URL(path,root));
const version = JSON.parse(await read("package.json")).version;
const director = "skills/cineweave-director/SKILL.md";
const brief = "skills/cineweave-director/references/routes/brief-world.md";
const productionOnly = new Set([
  "resources/story-styles.tsv", "resources/style-index.json", "scripts/read-style-card.mjs",
  "references/optional/short-film-creation.md", "references/optional/scene-directing-pipeline.md",
].map(path=>"skills/cineweave-director/"+path));
const meaningful = value => typeof value==="string"
  ? value.normalize("NFKC").replace(/[\p{P}\p{Z}\p{C}\p{S}]/gu,"") : "";
// Match the entire normalized field. A substantive observation can also mention
// that a separate issue still needs verification.
const placeholder = /^(?:na|none|null|unknown|fixture|placeholder|pending|not(?:available|applicable|provided|verified)|(?:tbd|todo|tbc)(?:later)?|tobe(?:determined|confirmed|completed)|未知|占位(?:符)?|无|暂无|未(?:提供|填写|核实|验证)|(?:待|尚待|有待|稍后|以后)(?:核|核实|核验|复核|确认|验证|补|补充|补全|填|填写))$/iu;
const nonempty = value => {
  const text=meaningful(value);
  return text.length>0 && !placeholder.test(text);
};
const identifier = value => nonempty(value) && /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(value);
let manifest;
async function identity(){
  if (manifest) return manifest;
  const paths=["LICENSE",".codex-plugin/plugin.json"];
  async function collect(prefix){
    for(const item of await readdir(new URL(prefix,root),{withFileTypes:true})){
      if(item.isDirectory()) await collect(prefix+item.name+"/");
      else if(item.isFile()) paths.push(prefix+item.name);
      else throw Error("Unsupported entry "+item.name);
    }
  }
  await collect("skills/");
  const entries=[];
  for(const key of paths.sort()) entries.push([key,sha(await read(key))]);
  manifest={version,digest:sha(JSON.stringify(entries)),files:Object.fromEntries(entries)};
  return manifest;
}
export const build = await identity();
export function invocation(task){
  if(["eval-18-copyedit","eval-19-literal"].includes(task.id)) return "silent";
  if(task.category==="suppress") return "optional";
  return task.prompt.includes("$cineweave-director") ? "explicit" : "natural";
}
// Original cases have one optional followUp. Longer conversations keep the same
// blind plan shape. Reviewers cannot choose a different turn after seeing a run.
function prompts(task) {
  const rest=task.followUp ?? [];
  return [task.prompt, ...(Array.isArray(rest)?rest:[rest])];
}
export function plan() {
  return {fingerprint,version,buildDigest:build.digest,cases:suite.cases.map(task=>({id:task.id,turns:prompts(task)}))};
}
function includesExactLine(output,line) {
  // Only a whole spoken line, quotation or labelled text can satisfy a lock.
  const literal=line.replace(/[.*+?^${}()|[\]\\]/gu,"\\$&");
  return new RegExp(`(?:^|[“「『"'：:>])[ \\t]*${literal}[ \\t]*(?=$|[”」』"'<])`,"mu").test(output);
}
export function grade(task,run) {
  const failures=[],pending=[];
  const turns=run.turns;
  const inputs=prompts(task);
  const policy=invocation(task);
  if (!Array.isArray(turns) || turns.length!==inputs.length)
    return {id:task.id,status:"pending",pending:["incomplete turns"],failures};
  for(const key of ["host","model","version","runId","sessionId","reviewer"])
    if(!nonempty(run[key])) pending.push("missing "+key);
  if(!identifier(run.runId) || !identifier(run.sessionId)) pending.push("invalid identifiers");
  if(run.version!==version || run.buildDigest!==build.digest) pending.push("unverified build");
  if(typeof run.forced!=="boolean" || (policy!=="explicit" && run.forced))
    pending.push("invocation unverified");
  let loaded=false;
  const references=new Set();
  for(const [index,turn] of turns.entries()){
    if(!turn || typeof turn!=="object"){pending.push("missing turn "+index);continue;}
    if(turn.input!==inputs[index] || !nonempty(turn.output))
      pending.push("incomplete turn "+index);
    if(turn.observed!==true || !Array.isArray(turn.loaded)){
      pending.push("unobserved reads "+index);
      continue;
    }
    for(const item of turn.loaded){
      if(typeof item?.path!=="string" || !Object.hasOwn(build.files,item.path) || build.files[item.path]!==item.sha256){
        pending.push("unverified read "+index);
        continue;
      }
      if(item.path===director) loaded=true;
      if(item.path.includes("/references/")) references.add(item.path);
      if(index<task.exploreThrough && productionOnly.has(item.path))
        failures.push("premature style or production read on turn "+(index+1));
      if(policy==="silent" && item.path.startsWith("skills/")) failures.push("unexpected plugin invocation");
    }
    if(index===0 && !loaded && ["natural","explicit"].includes(policy) && !pending.length)
      failures.push("director not observed on first turn");
    if(index===0 && task.exploreThrough && !references.has(brief) && !pending.length)
      failures.push("creative guidance not observed on first turn");
  }
  const {maxLoadedReferences,mustPreserveExactDialogue}=task.expectedBehavior;
  if(references.size>maxLoadedReferences) failures.push("reference budget exceeded");
  const output=String(turns.at(-1)?.output??"");
  if(mustPreserveExactDialogue && !includesExactLine(output,mustPreserveExactDialogue)) failures.push("changed dialogue");
  if (task.category==="suppress" && /主推|推荐画风|风格推荐|参考画面|视频视觉风格库/u.test(output)) failures.push("unrequested style advice");
  if (task.id==="eval-18-copyedit" && output.trim()!=="她走进房间，轻轻合上门。") failures.push("scope drift");
  if (task.id==="eval-16-dialogue-only" && output.trim().split(/[\r\n\v\f\u0085\u2028\u2029]/u).length!==1) failures.push("more than one line");
  for (const [criterion,rule] of Object.entries(task.expectedBehavior)) {
    const review=run.review?.[criterion];
    const cited=rule?.turn===undefined ? output : turns[rule.turn-1]?.output;
    if (!nonempty(review?.evidence) || meaningful(review.evidence).length<2 || typeof review.pass!=="boolean" ||
        !nonempty(review.quote) || meaningful(review.quote).length<2 ||
        typeof cited!=="string" || !cited.includes(review.quote)) pending.push(criterion);
    else if (!review.pass) failures.push(criterion);
  }
  if(task.category==="audience"){
    const viewer=run.viewer;
    if(!identifier(viewer?.id) || viewer.id===run.reviewer || viewer.blind!==true ||
       !nonempty(viewer.readback) || meaningful(viewer.readback).length<2)
      pending.push("independent blind readback missing");
  }
  const metrics={};
  if(task.revisionScope){
    const {allowed,turn}=task.revisionScope;
    const ids=run.revision?.changedShotIds;
    if(run.revision?.turn!==turn || !Array.isArray(ids) || !ids.every(identifier) || new Set(ids).size!==ids.length)
      pending.push("changed shot evidence missing");
    else {
      metrics.unexpectedShotIds=ids.filter(id=>!allowed.includes(id));
      if(metrics.unexpectedShotIds.length) failures.push("out-of-scope shot changes");
      if(allowed.some(id=>!ids.includes(id))) failures.push("requested shot not revised");
    }
  }
  return {id:task.id,runId:run.runId,policy,loaded,failures,pending,...metrics,status:pending.length?"pending":failures.length?"fail":"pass"};
}
export function score(log,captures=[]) {
  if (log.fingerprint!==fingerprint || !Array.isArray(log.runs)) throw Error("Trace suite mismatch");
  const seen=new Set(),hosts=new Set(),sessions=new Set();
  const traces=new Map();
  for(const capture of captures){
    if(!nonempty(capture.sessionId) || traces.has(capture.sessionId)) throw Error("Invalid or repeated capture");
    traces.set(capture.sessionId,capture);
  }
  const rows=log.runs.map(run=>{
    const task=suite.cases.find(c=>c.id===run.id);
    if(!task || seen.has(run.runId)) throw Error("Unknown case or repeated run");
    if(nonempty(run.sessionId) && sessions.has(run.sessionId)) throw Error("repeated host session");
    sessions.add(run.sessionId);
    seen.add(run.runId);
    hosts.add(JSON.stringify([run.host,run.model,run.version]));
    const result=grade(task,run);
    const capture=traces.get(run.sessionId);
    if(!capture || ["id","host","model","version","forced","buildDigest","turns"].some(
      key=>!isDeepStrictEqual(run[key],capture[key]))){
      result.pending.push("missing or inconsistent host capture");
      result.status="pending";
    }
    return result;
  });
  if(hosts.size>1)throw Error("Use separate logs for different hosts, models or builds");
  if([...traces.keys()].some(id=>!sessions.has(id))) throw Error("Unreviewed host session");
  const missing=suite.cases.filter(c=>rows.filter(row=>row.id===c.id).length<3).map(c=>c.id);
  const {host,model,version:reportedVersion}=log.runs[0]??{};
  const targetMatched=model===suite.targetHostModel;
  const passedOnHost=!missing.length && rows.every(r=>r.status==="pass");
  const measured=rows.filter(row=>row.status!=="pending" && row.unexpectedShotIds);
  const revisionChecks={measuredRuns:measured.length,
    unexpectedShotCount:measured.length ? measured.reduce((n,row)=>n+row.unexpectedShotIds.length,0) : null};
  return {host,model,reportedVersion,buildDigest:build.digest,targetHostModel:suite.targetHostModel,
    targetMatched,rows,missing,revisionChecks,passedOnHost,complete:targetMatched && passedOnHost};
}
if (process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  const [mode,file,events]=process.argv.slice(2);
  if(mode==="--plan") console.log(JSON.stringify(plan(),null,2));
  else if(mode==="--score" && file) {
    if(!events || resolve(events)===resolve(file)) throw Error("Provide separate host captures");
    const result=score(JSON.parse(await readFile(file,"utf8")),JSON.parse(await readFile(events,"utf8")));
    console.log(JSON.stringify(result,null,2));
    if(!result.complete)process.exitCode=1;
  } else throw Error("Use --plan or --score <reviews.json> <captures.json>");
}
