#!/usr/bin/env node
/** 按需合并已声明的制作索引。只读显式指定的 JSON，不跟随媒体定位或来源路径。 */
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {parseJsonStrict, snapshotJsonData} from "./parse-json.mjs";
import {checkDelivery, checkProjectWorkflow} from "./check-delivery.mjs";
import {checkShotReview} from "./check-shot-review.mjs";
import {validateVideoWorkbook} from "./check-video-plan.mjs";
import {checkChangeImpact} from "./check-change-impact.mjs";
import {bundledShapeErrors} from "./contract-shape.mjs";
import {checkEditorialTimeline, sameFrameRate, validateSequenceRhythmSpecSemantics} from "./editorial-timeline.mjs";

const documents = ["project","delivery","baseline","rhythm","video","review","timeline","bindings","impact"];
const options = new Map([["--scene","sceneIds"],["--shot","shotIds"],["--changed-shot","changedShotIds"],
  ["--changed-asset","changedAssetIds"],["--retime","retimeSegmentIds"]]);
const object = x => x !== null && typeof x === "object" && !Array.isArray(x);
const label = s => typeof s === "string" && s.length > 0 && s.trim() === s;
const distinct = xs => Array.isArray(xs) && xs.length && xs.every(label) && xs.length === new Set(xs).size;
const equal = (a,b) => a.length === b.length && a.every((item,i)=>item === b[i]);
const pair = (a,b) => JSON.stringify([a,b]);
const windowOf = r => [r.startFrame,r.startFrame+r.durationFrames];
const byId = rows => new Map(rows.map(row=>[row.id,row]));
function group(rows,key) {
  const map = new Map();
  for (const row of rows) {
    if (!map.has(row[key])) map.set(row[key],[]);
    map.get(row[key]).push(row);
  }
  return map;
}

function projectScenes(project) {
  return project.episodes.flatMap(ep=>ep.scenes.map(s=>({episodeId:ep.id,sceneId:s.id,shotIds:s.shotIds})));
}

// A frozen script breakdown is independent of whatever happened to be delivered.
// Partial cuts use local frames, but neighbours come from the original order.
function resolveScope(w,ctx) {
  const {fail,pending,out} = ctx, scenes = projectScenes(w.project);
  let baseline = w.baseline;
  if (baseline === undefined) {
    pending("BASELINE_MISSING","baseline","未提供选定剧本的独立场镜清单，无法排除项目和交付同时漏场。");
    baseline = scenes;
  } else if (baseline?.format === "cineweave-project-workflow/v1") {
    if (!checkProjectWorkflow(baseline).valid || baseline.projectId !== w.project.projectId) {
      fail("BASELINE","baseline","基线必须来自同一项目的有效快照。"); return;
    }
    if (!equal(w.project.declaredEpisodeIds,baseline.declaredEpisodeIds) && !out.partial)
      fail("BASELINE_MISMATCH","baseline.declaredEpisodeIds","项目与冻结清单的集号或集序不同。");
    baseline = projectScenes(baseline);
  }
  if (!Array.isArray(baseline) || !baseline.length ||
      baseline.some(s=>!object(s) || Object.keys(s).length !== 3 || !label(s.episodeId) || !label(s.sceneId) || !distinct(s.shotIds)) ||
      !distinct(baseline.map(s=>s.sceneId)) || !distinct(baseline.flatMap(s=>s.shotIds))) {
    fail("BASELINE","baseline","基线须按原顺序列出 episodeId、sceneId 和非空 shotIds，场号与镜号须各自唯一。"); return;
  }
  if (w.sceneIds && w.shotIds) {fail("SCOPE","scope","按场或按镜选择一种范围。"); return;}
  const selected = new Set(w.sceneIds ?? w.shotIds);
  const inScope = s => !w.sceneIds || selected.has(s.sceneId);
  const expand = rows => rows.filter(inScope).flatMap(s=>s.shotIds
    .filter(id=>!w.shotIds || selected.has(id)).map(id=>({episodeId:s.episodeId,sceneId:s.sceneId,id})));
  const expected = expand(baseline), actual = expand(scenes);
  if (out.partial && new Set(expected.map(s=>w.sceneIds ? s.sceneId : s.id)).size !== selected.size)
    fail("SCOPE","scope","指定的场号或镜号不在基线内。");
  const count = Math.max(expected.length,actual.length,w.delivery.shots.length);
  for (let i=0;i<count;i++) {
    const a=expected[i], b=actual[i], cut=w.delivery.shots[i];
    if (a?.id !== b?.id || a?.sceneId !== b?.sceneId || a?.episodeId !== b?.episodeId)
      fail("BASELINE_MISMATCH",`project.episodes[范围内第${i+1}镜]`,
        `基线 ${a ? [a.episodeId,a.sceneId,a.id].join("/") : "无"}，项目 ${b ? [b.episodeId,b.sceneId,b.id].join("/") : "无"}。`,a?.id ?? b?.id);
    if (a?.id !== cut?.id) fail("DELIVERY_SCOPE",`delivery.shots[${i}]`,
      `应交 ${a?.id ?? "无"}，实际 ${cut?.id ?? "无"}。`,a?.id ?? cut?.id);
  }
  if (!out.partial && out.remainingEpisodes.length)
    pending("EPISODE_UNEXPANDED","project.episodes","全片尚有未展开集。");
  out.coverageComplete = !!w.baseline && (out.partial || !out.remainingEpisodes.length);
  ctx.order = baseline.flatMap(s=>s.shotIds);
}

function reportContractErrors(errors,code,key,fail) {
  for (const error of errors) {
    const [prefix] = error.split(" ",1);
    fail(code,key+prefix.slice(1),error.slice(prefix.length+1));
  }
  return errors.length===0;
}

function checkRhythm(w,ctx) {
  const {rhythm:r}=w, {out,fail}=ctx;
  const errors=bundledShapeErrors("sequence-rhythm-spec.schema.json",r);
  if (!errors.length) validateSequenceRhythmSpecSemantics(r,errors);
  if (!reportContractErrors(errors,"RHYTHM_CONTRACT","rhythm",fail)) return;
  if (!sameFrameRate(r.timebase,w.project.frameRate)) fail("FRAME_RATE","rhythm.timebase","节奏与项目时基不一致。");
  if (w.timeline?.storyboardRef && ["kind","id","version","contentHash"].some(k=>r.storyboardRef[k]!==w.timeline.storyboardRef[k]))
    fail("STORYBOARD_CONFLICT","rhythm.storyboardRef","节奏与剪辑须引用同一版分镜。");
  if (!equal(r.shotWindows.map(s=>s.shotId),out.shots.map(s=>s.shotId))) {
    fail("RHYTHM_SCOPE","rhythm.shotWindows","节奏须按本次交付顺序覆盖同一批镜号。");return;
  }
  const pauses=group(r.breathingPoints,"shotId");
  for (const [i,row] of r.shotWindows.entries()) {
    const shot=out.shots[i], end=row.endFrame+1;
    if (!Number.isSafeInteger(end) || !equal([row.startFrame,end],shot.cut))
      fail("RHYTHM_CUT",`rhythm.shotWindows[${i}]`,`节奏含尾帧，换算为 [${row.startFrame}, ${end})，与交付 [${shot.cut.join(", ")}) 不符。`,row.shotId);
    shot.rhythm={inclusiveWindow:[row.startFrame,row.endFrame],breathingFrames:(pauses.get(row.shotId) ?? []).map(p=>p.frame)};
  }
}

function checkVideo(w,ctx) {
  const {fail,pending,out,shots} = ctx;
  if (!sameFrameRate(w.video?.frameRate,w.project.frameRate)) fail("FRAME_RATE","video.frameRate","视频与项目时基不一致。");
  const result=validateVideoWorkbook(w.video,w.evaluationDate === undefined ? {} : {evaluationDate:w.evaluationDate});
  const input = byId(Array.isArray(w.video?.nodes) ? w.video.nodes.filter(object) : []);
  for (const [list,report] of [[result.errors,fail],[result.pending,pending],[result.warnings,ctx.warn]]) {
    for (const issue of list) report(issue.code,`video.nodes[${issue.nodeId ?? "*"}]`,issue.message,input.get(issue.nodeId)?.shotId);
  }
  if (!result.valid) return;
  for (const node of result.nodes) {
    if (!node.type.startsWith("video_")) continue;
    const raw=input.get(node.id), {shotId}=raw, shot=shots.get(shotId), path=`video.nodes[${node.id}]`;
    if (!shotId) {pending("VIDEO_UNBOUND",path,"视频节点未声明 shotId，不能按名称猜测归属。");continue;}
    if (!shot) {fail("VIDEO_SCOPE",path,"视频节点不属于交付范围。",shotId);continue;}
    const source=node.cut?.sourceWindow ?? node.timing?.editWindow;
    if (!source) {pending("VIDEO_TIMING",path,"该节点没有可核对的采用区间。",shotId);continue;}
    const timeline=node.cut ? [node.cut.startFrame,node.cut.endFrame] : shot.cut;
    if (!node.cut && source[1]-source[0] !== timeline[1]-timeline[0])
      fail("VIDEO_DURATION",path,"可用源时长与交付时长不符，请声明裁切或变速及成片坐标。",shotId);
    if ("candidateId" in raw && ctx.candidates.get(raw.candidateId)?.shotId!==shotId)
      fail("VIDEO_CANDIDATE",path,"节点声明的精确候选不在本镜中。",shotId);
    shot.videoNodes.push({nodeId:node.id,sourceWindow:source,timelineWindow:timeline,mode:node.cut?.mode ?? "direct",
      candidateId:raw.candidateId ?? null});
  }
  for (const shot of out.shots) {
    if (!shot.videoNodes.length) {pending("VIDEO_MISSING","video.nodes","缺少本镜的视频时长依据。",shot.shotId);continue;}
    let cursor=shot.cut[0];
    for (const node of shot.videoNodes) {
      const [start,end]=node.timelineWindow;
      if (start !== cursor || end>shot.cut[1]) fail("VIDEO_CUT",`video.nodes[${node.nodeId}]`,"视频节点没有按交付顺序连续覆盖本镜。",shot.shotId);
      cursor=end;
    }
    if (cursor !== shot.cut[1]) fail("VIDEO_CUT","video.nodes","视频节点与交付出点不一致。",shot.shotId);
  }
}

// A whole-shot cue sheet and a returned clip have different frame origins.
// Compare source coordinates only on explicit, exact candidate bindings.
function linkVideo(w,ctx) {
  const {out,fail,pending}=ctx;
  const inputs=byId(w.video.nodes);
  for (const shot of out.shots) for (const node of shot.videoNodes) {
    const {shotId}=shot, [a,b]=node.timelineWindow, [start,end]=node.sourceWindow;
    const path=`video.nodes[${node.nodeId}]`;
    const parts=shot.segments.filter(p=>p.timelineWindow[0]<b && p.timelineWindow[1]>a);
    if (node.candidateId) for (const p of parts) {
      if (!p.candidateId) continue;
      const retime=node.mode==="retime" || p.mode==="retime";
      const match=retime ? node.mode===p.mode && equal(p.timelineWindow,node.timelineWindow) && equal(p.sourceWindow,node.sourceWindow)
        : p.sourceWindow[0]-p.timelineWindow[0]===start-a;
      if (p.candidateId!==node.candidateId || !match)
        fail("VIDEO_SOURCE",path,"精确候选的源帧或采用位置与剪辑不符。整体声画设计可省略 candidateId。",shotId);
    }
    for (const cue of inputs.get(node.nodeId).cues ?? []) {
      const entry={nodeId:node.nodeId,cueId:cue.id,track:cue.track,nodeWindow:[cue.startFrame,cue.endFrame],
        timelineWindow:null,parts:[]};
      shot.cues.push(entry);
      if (cue.startFrame<start || cue.endFrame>end || node.mode==="retime") continue;
      const x=a+(cue.startFrame-start), y=a+(cue.endFrame-start);
      entry.timelineWindow=[x,y];
      for (const p of parts) {
        const [l,r]=p.timelineWindow, low=Math.max(l,x), high=Math.min(r,y);
        if (low>=high) continue;
        const origin=p.sourceWindow?.[0];
        entry.parts.push({candidateId:p.candidateId,segmentId:p.segmentId,timelineWindow:[low,high],
          sourceWindow:p.mode==="direct" ? [origin+(low-l),origin+(high-l)] : null});
      }
      if (entry.parts.length>1 && ["dialogue","sound"].includes(cue.track))
        pending("CUE_SPLICE",path,`${cue.id} 跨越采用段，需听审接点两侧或核对独立混音。`,shotId);
    }
  }
}

function checkReview(w,{fail,pending,out}) {
  const r=checkShotReview(w.review);
  for (const message of r.errors) fail("REVIEW","review",message);
  if (!equal(w.review.shotIds,out.shots.map(s=>s.shotId))) fail("REVIEW_SCOPE","review.shotIds","评审须按交付顺序覆盖同一批镜号。");
  for (const id of r.exemptShotIds) pending("REVIEW_EXEMPT","review.reviews","该镜所有视角均豁免，尚无实质结论。",id);
  for (const row of r.openItems) pending("REVIEW_OPEN","review.reviews",`${row.role} 仍为 ${row.status}。`,row.shotId);
  out.reviewComplete=r.reviewComplete;
  out.reviewScope={mode:w.review.mode,sourceType:w.review.source.type,sourceId:w.review.source.id,version:w.review.source.version};
}

// A returned file may cover several shots. Resolve media + shot together,
// and check that every declaration about that same file agrees.
function resolveBindings(w,ctx,segments) {
  const {fail,candidates}=ctx, index=new Map(), media=new Map(), assigned=new Set();
  const used = new Set(segments.filter(s=>s.segmentType==="media").map(s=>pair(s.mediaId,s.shotId)));
  if (w.bindings !== undefined && !Array.isArray(w.bindings)) {fail("INPUT","bindings","需要媒体与候选的配对数组。");return index;}
  for (const [i,row] of (w.bindings ?? []).entries()) {
    const path=`bindings[${i}]`;
    if (!object(row) || Object.keys(row).length!==2 || !label(row.mediaId) || !label(row.candidateId)) {
      fail("INPUT",path,"每条绑定只含 mediaId 和 candidateId。");continue;
    }
    const c=candidates.get(row.candidateId);
    if (!c) {fail("BINDING_UNKNOWN",path,"候选未登记在项目表。");continue;}
    const key=pair(row.mediaId,c.shotId), other=media.get(row.mediaId);
    if (!used.has(key)) {fail("BINDING_SHOT",path,"时间线未在该镜使用此媒体，核对镜号和候选。",c.shotId);continue;}
    if (index.has(key) || assigned.has(c.id)) {fail("BINDING_DUPLICATE",path,"同一镜的媒体不能指向多个候选，同一候选也不能重复绑定。",c.shotId);continue;}
    if (other && (other.locator !== c.media?.locator || other.totalFrames !== c.media?.totalFrames))
      fail("BINDING_MEDIA",path,"跨镜共用同一媒体时，返回定位和总帧数必须相同。",c.shotId);
    media.set(row.mediaId,c.media); assigned.add(c.id); index.set(key,c);
  }
  return index;
}

function staleInputs(c,shot,assets) {
  return c.inputRevision!==shot.revision || c.assetInputs.length!==shot.assets.length ||
    c.assetInputs.some(x=>assets.get(x.assetId)?.revision!==x.revision ||
      !shot.assets.some(y=>y.assetId===x.assetId && y.revision===x.revision));
}

function appendSelection(shot,c,segment,ctx,path) {
  const {pending,fail,affected,assets}=ctx, {shotId}=shot;
  shot.segments.push({...segment,candidateId:c?.id ?? null});
  if (segment.sourceWindow) {
    const [a,b]=segment.sourceWindow, [start,end]=segment.timelineWindow;
    if (segment.mode==="retime") pending("RETIME_REVIEW",path,"需观看变速后的动作、口型、声桥与同步。",shotId);
    else if (b-a !== end-start) fail("SEGMENT_DURATION",path,`源段 ${b-a} 帧与剪辑 ${end-start} 帧不等。请明确变速或修正区间。`,shotId);
    if (!c) {pending("BINDING_MISSING",path,"缺少媒体到本镜候选的精确绑定。",shotId);return;}
    if (!c.media) {fail("SELECTION_NO_MEDIA",path,"选中的候选没有返回媒体声明。",shotId);return;}
    if (b > c.media.totalFrames) fail("SOURCE_BOUNDS",path,`源段越过候选 ${c.id} 的总帧数。`,shotId);
    if (staleInputs(c,ctx.projectShots.get(shotId),assets)) {
      pending("STALE_SELECTION",path,`候选 ${c.id} 的镜头或资产输入已变化，保留原始记录并复核。`,shotId);
      affected.add(shotId);
    }
  } else pending("PLACEHOLDER",path,"占位段还没有准确来源。",shotId);
}

function checkSelections(w,ctx) {
  const {fail,pending,out,shots,adopted}=ctx;
  if (w.timeline === undefined) {
    if (w.bindings || w.retimeSegmentIds) fail("INPUT","timeline","媒体绑定及片段变速须随时间线提供。");
    for (const shot of out.shots) {
      const c=adopted.get(shot.shotId);
      if (!c) {pending("SELECTION_MISSING","project.candidates","尚未选定采用区间。",shot.shotId);continue;}
      const sourceWindow=[c.adoptedWindow.startFrame,c.adoptedWindow.endFrame];
      const mode=shot.videoNodes.length===1 && shot.videoNodes[0].mode==="retime" &&
        equal(shot.videoNodes[0].sourceWindow,sourceWindow) ? "retime" : "direct";
      appendSelection(shot,c,{segmentId:null,mediaId:null,mode,sourceWindow,timelineWindow:shot.cut},ctx,"project.candidates");
    }
    return;
  }
  const plan=w.timeline;
  if (!reportContractErrors(bundledShapeErrors("editorial-timeline-plan.schema.json",plan),"TIMELINE_CONTRACT","timeline",fail)) return;
  const checked=checkEditorialTimeline(plan);
  for (const e of checked.errors) fail(e.code,"timeline"+e.path.slice(1),e.message);
  if (!checked.valid) return;
  if (plan.tracks.length !== 1 || plan.tracks[0].trackType !== "picture" || plan.transitions.some(t=>t.type !== "cut") ||
      plan.tracks[0].segments.some(s=>s.segmentType==="gap")) {
    fail("CUT_ONLY","timeline.tracks","仅核对单条主画面硬切。叠加、空段或非硬切须在剪辑工具另核。");return;
  }
  if (!sameFrameRate(plan.frameRate,w.project.frameRate)) fail("FRAME_RATE","timeline.frameRate","剪辑计划与项目时基不一致。");
  if (plan.timelineRange.startFrame !== 0 || plan.timelineRange.durationFrames !== w.delivery.totalFrames)
    fail("TIMELINE_RANGE","timeline.timelineRange","交付须从 0 覆盖至 totalFrames。");
  const segments=plan.tracks[0].segments, bindings=resolveBindings(w,ctx,segments), retime=new Set(w.retimeSegmentIds);
  for (const [i,s] of segments.entries()) {
    const shot=shots.get(s.shotId), path=`timeline.tracks[0].segments[${i}]`;
    if (!shot) {fail("SHOT_RANGE",path,"剪辑片段引用了范围外的镜头。",s.shotId);continue;}
    const timelineWindow=windowOf(s.timelineRange);
    if (timelineWindow[0] < shot.cut[0] || timelineWindow[1] > shot.cut[1])
      fail("SHOT_RANGE",path,"片段跨越交付镜头边界。",s.shotId);
    if (s.shotSpecRef.version !== shot.revision)
      fail("SHOT_REVISION",path,"剪辑计划引用的镜头规格版次与项目镜头修订不同。",s.shotId);
    const c=bindings.get(pair(s.mediaId,s.shotId)), sourceWindow=s.sourceRange ? windowOf(s.sourceRange) : null;
    const mode=!sourceWindow ? "placeholder" : retime.delete(s.segmentId) ? "retime" : "direct";
    appendSelection(shot,c,{segmentId:s.segmentId,mediaId:s.mediaId ?? null,mode,sourceWindow,timelineWindow},ctx,path);
  }
  if (retime.size) fail("RETIME_TARGET","retimeSegmentIds","变速须指向实际媒体片段的准确 ID。");
  for (const shot of out.shots) {
    const c=adopted.get(shot.shotId), first=shot.segments[0];
    if (!first) fail("SHOT_RANGE","timeline.tracks[0]","镜头未进入时间线。",shot.shotId);
    if (c && (shot.segments.length !== 1 || c.id !== first.candidateId ||
        !equal([c.adoptedWindow.startFrame,c.adoptedWindow.endFrame],first.sourceWindow)))
      fail("ADOPTION_CONFLICT","project.candidates","单段采用声明与时间线不一致。多段采用只在时间线维护。",shot.shotId);
  }
}

function collectChanges(w,ctx) {
  const {out,affected,assets,projectShots,fail,pending}=ctx, changedAssets = new Set(w.changedAssetIds);
  for (const id of w.changedShotIds ?? []) {
    if (!projectShots.has(id)) fail("CHANGE_TARGET","changedShotIds","变更镜头不在项目中。",id);
    else affected.add(id);
  }
  for (const id of changedAssets) if (!assets.has(id)) fail("CHANGE_TARGET","changedAssetIds","变更资产不在项目中。");
  if (w.impact !== undefined) {
    const result=checkChangeImpact(w.impact);
    for (const issue of result.errors) fail(issue.code,"impact."+(issue.location ?? "$"),issue.message);
    if (result.valid) {
      const known=byId(w.impact.artifacts), changes=new Set(result.changedSources);
      const edges=new Set(w.impact.dependencies.map(edge=>pair(edge.source,edge.consumer)));
      for (const id of new Set([...result.changedSources,...result.affected,...result.needsReview])) {
        if (projectShots.has(id) && assets.has(id)) {fail("IMPACT_AMBIGUOUS","impact.artifacts","变更 ID 同时命中镜头与资产，请使用唯一 ID。");continue;}
        if (projectShots.has(id)) affected.add(id);
        if (assets.has(id) && (!changes.has(id) || result.needsReview.includes(id) || result.affected.includes(id))) changedAssets.add(id);
      }
      for (const shot of out.shots) {
        // Only an exact edge can justify excluding a consumer of a changed
        // asset. An omitted edge cannot mean "the shot uses another field".
        const missing=shot.assetInputs.some(a=>changes.has(a.assetId) &&
          (!edges.has(pair(a.assetId,shot.shotId)) || known.get(a.assetId)?.revision!==a.revision));
        if (missing || known.get(shot.shotId)?.revision !== shot.revision || result.needsReview.includes(shot.shotId)) {
          pending("IMPACT_UNCERTAIN","impact.artifacts","变更图缺少当前镜头版次或依赖依据，不能推断不受影响。",shot.shotId);
          affected.add(shot.shotId);
        }
      }
      out.impact={changedSources:result.changedSources,affected:result.affected,needsReview:result.needsReview};
    }
  }
  for (const s of projectShots.values()) {
    if (s.assets.some(a=>changedAssets.has(a.assetId) || a.revision !== assets.get(a.assetId)?.revision)) affected.add(s.id);
  }
  for (const shot of out.shots) {
    if (shot.assetInputs.some(a=>a.revision !== assets.get(a.assetId)?.revision))
      pending("STALE_ASSET_INPUT","project.shots","镜头仍使用过期资产，先判断是否需要更新。",shot.shotId);
  }
}

function collectCuts({order,shots,out,affected}) {
  const seams=[];
  for (const [i,id] of order.entries()) {
    const shot=shots.get(id), previous=shots.get(order[i-1]);
    if (i && (shot || previous) && (affected.has(id) || affected.has(order[i-1]))) {
      const adjacent=!previous || !shot || previous.cut[1]===shot.cut[0];
      seams.push({fromShotId:order[i-1],toShotId:id,frame:adjacent ? shot?.cut[0] ?? previous.cut[1] : null,
        external:!previous || !shot,fromSegmentId:previous?.segments.at(-1)?.segmentId ?? null,toSegmentId:shot?.segments[0]?.segmentId ?? null});
    }
    if (!shot || !affected.has(id)) continue;
    for (let j=1;j<shot.segments.length;j++) seams.push({fromShotId:id,toShotId:id,frame:shot.segments[j].timelineWindow[0],
      external:false,fromSegmentId:shot.segments[j-1].segmentId,toSegmentId:shot.segments[j].segmentId});
  }
  out.recheckCuts=seams;
  out.recheckCues=out.shots.filter(s=>affected.has(s.shotId))
    .flatMap(s=>s.cues.map(cue=>({shotId:s.shotId,...cue})));
  out.affectedShotIds=order.filter(id=>affected.has(id));
  // An unconfirmed generation surface does not require replacing an existing
  // cut. Keep it pending for the next generation, outside the editorial scope.
  const providerOnly=new Set(["CAPABILITY_SCOPE","MODE_UNKNOWN","DURATION_SELECTION","REFERENCE_LIMITS_UNKNOWN"]);
  const unresolved=new Set(out.needsReview.filter(item=>!providerOnly.has(item.code)).map(item=>item.shotId));
  out.retainShotIds=out.shots.filter(s=>!affected.has(s.shotId) && !unresolved.has(s.shotId) &&
    s.segments.length && s.segments.every(part=>part.candidateId)).map(s=>s.shotId);
}

function assemble(w,ctx) {
  const {out,fail}=ctx;
  if (!object(w) || !object(w.project) || !object(w.delivery) || Object.keys(w).some(k=>
    !documents.includes(k) && ![...options.values(),"evaluationDate"].includes(k))) {
    fail("INPUT","$","需要项目表和交付表，不能提供未知字段。");return;
  }
  for (const key of options.values()) if (key in w && !distinct(w[key])) {
    fail("SCOPE",key,"须提供非空、互不重复的准确 ID。");return;
  }
  if ("evaluationDate" in w && !("video" in w)) fail("INPUT","evaluationDate","日期比较须随视频表提供。");
  out.partial=!!(w.sceneIds || w.shotIds);
  out.skippedChecks=documents.filter(k=>!(k in w));
  const project=checkProjectWorkflow(w.project), delivery=checkDelivery(w.delivery);
  for (const e of project.errors) fail(e.code,"project"+e.path.slice(1),e.message);
  for (const message of delivery.errors) fail("DELIVERY","delivery",message);
  if (!sameFrameRate(w.project.frameRate,w.delivery.frameRate)) fail("FRAME_RATE","delivery.frameRate","项目与交付时基不一致。");
  if (out.errors.length) return;
  out.projectId=w.project.projectId;
  out.frameRate={...w.project.frameRate};
  out.totalFrames=w.delivery.totalFrames;
  out.remainingEpisodes=project.remaining;
  resolveScope(w,ctx);
  if (out.errors.length) return;
  ctx.projectShots=byId(w.project.shots);
  ctx.assets=byId(w.project.assets);
  ctx.candidates=byId(w.project.candidates);
  ctx.adopted=new Map(w.project.candidates.filter(c=>c.adopted).map(c=>[c.shotId,c]));
  const takes=group(w.project.candidates,"shotId");
  const previs=group(w.project.previsGroups.flatMap(g=>g.shotIds.map(shotId=>({shotId,id:g.id,status:g.status}))),"shotId");
  for (const {id,startFrame,endFrame} of w.delivery.shots) {
    const s=ctx.projectShots.get(id), candidates=takes.get(id) ?? [];
    const row={shotId:id,episodeId:s.episodeId,sceneId:s.sceneId,revision:s.revision,
      assetInputs:s.assets.map(a=>({...a})),previsGroups:(previs.get(id) ?? []).map(g=>({id:g.id,status:g.status})),
      candidates:candidates.map(c=>({id:c.id,inputRevision:c.inputRevision,stale:staleInputs(c,s,ctx.assets),mediaDeclared:!!c.media,
        totalFrames:c.media?.totalFrames ?? null})),cut:[startFrame,endFrame],segments:[],videoNodes:[],cues:[]};
    ctx.shots.set(id,row);out.shots.push(row);
    out.pendingMedia.push({shotId:id,code:candidates.some(c=>c.media) ? "WATCH_REQUIRED" : "MEDIA_MISSING",
      message:candidates.some(c=>c.media) ? "逐镜看实际候选并试剪，核对动作、声音与切点。" : "尚无返回媒体声明。"});
  }
  if ("rhythm" in w) checkRhythm(w,ctx);
  if ("video" in w) checkVideo(w,ctx);
  if ("review" in w) checkReview(w,ctx);
  checkSelections(w,ctx);
  if ("video" in w && !out.errors.length) linkVideo(w,ctx);
  collectChanges(w,ctx);
  if (!out.errors.length) collectCuts(ctx);
}

export function checkHandoff(input) {
  const out={format:"cineweave-handoff-report/v1",canonical:false,valid:false,scope:"plan_only",partial:false,coverageComplete:false,reviewComplete:false,
    mediaVerified:false,productionReady:false,sourceAuthorityVerified:false,providerExecution:false,
    errors:[],needsReview:[],pendingMedia:[],warnings:[],shots:[],affectedShotIds:[],retainShotIds:[],recheckCuts:[],recheckCues:[]};
  const report=list=>(code,path,message,shotId)=>list.push({code,path,message,...(label(shotId)?{shotId}:{})});
  const ctx={out,fail:report(out.errors),pending:report(out.needsReview),warn:report(out.warnings),
    affected:new Set(),shots:new Map()};
  try {
    const {value,error}=snapshotJsonData(input,"$");
    if (error) ctx.fail("INPUT",error.location,error.message);
    else assemble(value,ctx);
  } catch (error) {ctx.fail("INPUT","$",error.message);}
  out.valid=!out.errors.length;
  if (!out.valid) {
    out.coverageComplete=false;out.reviewComplete=false;
    out.retainShotIds=[];out.affectedShotIds=[];out.recheckCuts=[];out.recheckCues=[];
  }
  out.localization={locale:"zh-CN",summary:!out.valid ? "交接存在矛盾，先修正 errors。" :
    out.needsReview.length ? "已核对提供的表格，仍有缺失依据或待复核项。" : "所提供的交接声明一致。仍须审看实际媒体。"};
  return out;
}

function main(args) {
  if (args.length===1 && args[0]==="--help") {
    console.log("node check-handoff.mjs --project 项目.json --delivery 交付.json [--baseline 场镜清单.json] [--scene 场号 | --shot 镜号] [--rhythm 节奏.json] [--video 声画.json] [--evaluation-date YYYY-MM-DD] [--review 评审.json] [--timeline 剪辑.json --bindings 绑定.json] [--retime 片段号] [--impact 影响.json] [--changed-shot 镜号] [--changed-asset 资产号]\n只读指定 JSON 及随包契约。ID 参数可重复。退出 0 表示所给声明一致，1 表示错误，2 表示缺依据或待复查。媒体始终未核验。");
    return;
  }
  const w=Object.create(null);
  for (let i=0;i<args.length;i+=2) {
    const flag=args[i],value=args[i+1];
    if (!flag.startsWith("--") || !value || value.startsWith("--")) throw Error("参数或值缺失，请用 --help 检查用法。");
    if (options.has(flag)) {(w[options.get(flag)] ??= []).push(value);continue;}
    const key=flag==="--evaluation-date" ? "evaluationDate" : flag.slice(2);
    if (key in w || (!documents.includes(key) && flag!=="--evaluation-date")) throw Error("未知或重复参数 "+flag);
    w[key]=key==="evaluationDate" ? value : parseJsonStrict(new TextDecoder("utf-8",{fatal:true}).decode(readFileSync(value)));
  }
  const result=checkHandoff(w);
  console.log(JSON.stringify(result,null,2));
  process.exitCode=!result.valid ? 1 : result.needsReview.length ? 2 : 0;
}
if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {main(process.argv.slice(2));}
  catch (error) {console.error("交接检查无法读取参数或 JSON。"+error.message);process.exitCode=1;}
}
