import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {checkHandoff} from "../skills/cineweave-director/scripts/check-handoff.mjs";
import {NODE_TAGS,projectDialogue} from "../skills/cineweave-director/scripts/check-video-plan.mjs";

const root = new URL("../skills/cineweave-director/",import.meta.url);
const rain = JSON.parse(readFileSync(new URL("resources/contracts/examples/editorial-timeline-plan.json",root)));
const rate = {numerator:24,denominator:1};
const candidate = (id,shotId,frames) => ({
  id,shotId,inputRevision:1,assetInputs:[],media:{locator:"fixture:"+id,totalFrames:frames},
  adopted:false,adoptedWindow:null,
});
function work(ids=["s1","s2","s3"], boundaries=[0,72,192,288]) {
  const baseline=ids.map((id,i)=>({episodeId:"E1",sceneId:"Scene"+(i+1),shotIds:[id]}));
  const project={
    format:"cineweave-project-workflow/v1", canonical:false,projectId:"station",frameRate:rate,
    declaredEpisodeIds:["E1"],episodes:[{id:"E1",purpose:"分别",entryState:"递伞前",exitState:"松手",
      source:{path:"fixture:script.md",revision:1},scenes:baseline.map(s=>({id:s.sceneId,shotIds:[...s.shotIds]}))}],
    characters:[],appearances:[],assets:[],previsGroups:[],candidates:[],
    shots:ids.map((id,i)=>({id,revision:1,episodeId:"E1",sceneId:baseline[i].sceneId,characters:[],assets:[]})),
    claims:{allEpisodesExpanded:true,mediaComplete:false},
  };
  const delivery={frameRate:rate,totalFrames:boundaries.at(-1),shots:ids.map((id,i)=>({id,startFrame:boundaries[i],endFrame:boundaries[i+1]}))};
  return {project,baseline,delivery};
}
function station() {
  const w=work(), timeline=structuredClone(rain);
  timeline.timelineRange.durationFrames=288;
  timeline.markers=[];timeline.transitions=[];timeline.conformStatus="conformed";
  const cuts=[
    ["s1","wide",0,72,0],["s2","A",72,72,12],["s2","B",144,48,24],["s3","look",192,96,0],
  ];
  w.bindings=[];
  timeline.tracks[0].segments=cuts.map(([shotId,id,startFrame,durationFrames,source],i)=>{
    const mediaId="media."+id.toLowerCase();
    w.project.candidates.push(candidate(id,shotId,source+durationFrames));
    w.bindings.push({mediaId,candidateId:id});
    return {segmentType:"media",segmentId:"cut"+i,shotId,mediaId,
      shotSpecRef:{...rain.tracks[0].segments[0].shotSpecRef,id:shotId},
      timelineRange:{startFrame,durationFrames},sourceRange:{startFrame:source,durationFrames}};
  });
  return {...w,timeline};
}
function video(w) {
  return {format:"cineweave-video-workbook/v1",frameRate:rate,nodes:w.delivery.shots.map(({id:shotId,startFrame,endFrame})=>{
    const id="V"+shotId;
    return {id,shotId,startFrame,endFrame,type:"video_t2v",dependsOn:[],references:[],cues:[],
      prompt:["节点","目标","约束",...NODE_TAGS.video_t2v].map(t=>`<${t}>${t==="节点"?id:"交接"}</${t}>`).join("\n"),
      timing:{headFrames:0,editFrames:endFrame-startFrame,tailFrames:0},
      capability:{status:"unknown",mode:"t2v"}};
  })};
}
function review(ids) {
  return {mode:"focused",source:{id:"design",version:1,type:"design"},roles:["continuity"],shotIds:ids,
    reviews:ids.map(shotId=>({role:"continuity",shotId,status:"pass",criterion:"手部位置",observation:"设计保持原握持",sourceLocator:"fixture:"+shotId}))};
}
const has=(items,code)=>items.some(x=>x.code===code);
function rejects(input,code) {
  const r=checkHandoff(input);
  assert.equal(r.valid,false,code);
  assert.ok(has(r.errors,code),code+" "+JSON.stringify(r.errors));
  assert.equal(r.coverageComplete,false);
}

test("三镜十二秒四段合片，按统一坐标返回镜内和相邻切点，不读取或批准媒体",()=>{
  const w=station();w.changedShotIds=["s2"];w.delivery.frameRate={numerator:48,denominator:2};
  const before=structuredClone(w), r=checkHandoff(w);
  assert.ok(r.valid,JSON.stringify(r.errors));assert.ok(r.coverageComplete);
  assert.deepEqual(w,before);
  assert.deepEqual(r.shots[1].segments.map(s=>[s.candidateId,s.sourceWindow,s.timelineWindow]),
    [["A",[12,84],[72,144]],["B",[24,72],[144,192]]]);
  assert.deepEqual(r.recheckCuts.map(c=>c.frame),[72,144,192]);
  assert.deepEqual(r.affectedShotIds,["s2"]);
  assert.deepEqual(r.retainShotIds,["s1","s3"]);
  assert.ok(r.pendingMedia.some(x=>x.shotId==="s2"));
  for(const key of ["mediaVerified","productionReady","sourceAuthorityVerified","providerExecution"]) assert.equal(r[key],false,key);
  assert.ok(!JSON.stringify(r).includes("fixture:"));
});

test("雨夜茶楼从前72帧加48帧占位，到两段具名来源，仍须看实际画面",()=>{
  const timeline=structuredClone(rain), [one,two]=timeline.tracks[0].segments;
  const w={...work([one.shotId,two.shotId],[0,72,120]),timeline,bindings:[{mediaId:one.mediaId,candidateId:"A"}]};
  w.project.candidates.push(candidate("A",one.shotId,72));
  const before=checkHandoff(w);assert.ok(before.valid,JSON.stringify(before.errors));
  assert.ok(has(before.needsReview,"PLACEHOLDER"));
  assert.equal(before.shots[1].segments[0].candidateId,null);
  Object.assign(two,{segmentType:"media",mediaId:"media.fixture",sourceRange:{startFrame:12,durationFrames:48}});
  w.project.candidates.push(candidate("B",two.shotId,60));
  w.bindings.push({candidateId:"B",mediaId:"media.fixture"});
  timeline.conformStatus="conformed";
  const after=checkHandoff(w);assert.ok(after.valid,JSON.stringify(after.errors));
  assert.ok(!has(after.needsReview,"PLACEHOLDER"));
  assert.deepEqual(after.shots[0].segments,before.shots[0].segments);
  assert.deepEqual(after.shots[1].segments[0].sourceWindow,[12,60]);
  assert.equal(after.mediaVerified,false);
});

test("渡口文档中的局部命令直接执行，交付本场并保留其余集及媒体为待审",t=>{
  const text=readFileSync(new URL("references/optional/project-workflow.md",root),"utf8");
  const section=text.split("## 跨表交接")[1], [hand,workbook]=section.split("## 可选只读工作表");
  const blocks=s=>[...s.matchAll(/```json\r?\n([\s\S]*?)\r?\n```/gu)].map(m=>JSON.parse(m[1]));
  const [baseline,delivery]=blocks(hand), project=blocks(workbook).find(x=>x.projectId==="river-letter");
  const dir=mkdtempSync(join(tmpdir(),"cw-docs-"));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  for (const [name,value] of Object.entries({project,baseline,delivery})) writeFileSync(join(dir,name+".json"),JSON.stringify(value));
  const [,command,...options]=hand.match(/^node scripts\/check-handoff\.mjs .+$/mu)[0].trim().split(/\s+/u);
  assert.equal(command,"scripts/check-handoff.mjs");
  const result=spawnSync(process.execPath,[fileURLToPath(new URL(command,root)),...options],{cwd:dir,encoding:"utf8"});
  assert.equal(result.status,2,result.stderr+result.stdout);
  const r=JSON.parse(result.stdout);
  assert.ok(r.partial && r.coverageComplete && r.valid);
  assert.deepEqual(r.remainingEpisodes,["E02"]);
  assert.ok(has(r.needsReview,"SELECTION_MISSING"));
});

test("节奏含首尾的 [0,100] 对应交付 [0,101)，不接受差一帧、错分镜或虚假边界",()=>{
  const rhythm=JSON.parse(readFileSync(new URL("resources/contracts/examples/sequence-rhythm-spec.json",root)));
  const id=rhythm.shotWindows[0].shotId, w={...work([id],[0,101]),rhythm};
  const ok=checkHandoff(w);
  assert.ok(ok.valid,JSON.stringify(ok.errors));
  assert.deepEqual(ok.shots[0].rhythm,{inclusiveWindow:[0,100],breathingFrames:[88]});
  rejects({...work([id],[0,100]),rhythm},"RHYTHM_CUT");
  rejects({...work(),rhythm},"RHYTHM_SCOPE");
  rejects({...station(),rhythm},"STORYBOARD_CONFLICT");
  rhythm.breathingPoints[0].frame=101;
  rejects(w,"RHYTHM_CONTRACT");
  rhythm.breathingPoints[0].frame=88;
  rhythm.planningBoundary.generatesMedia=true;
  rejects(w,"RHYTHM_CONTRACT");
});

test("台词从声画设计落到成片，再按片段反查源帧，跨接点和声桥保留听审",()=>{
  const w=station();w.video=video(w);w.changedShotIds=["s2"];
  const n=w.video.nodes[1], cue={id:"D1",track:"dialogue",speaker:"姐姐",text:"走。",authoritativeText:"走。",
    startFrame:15,endFrame:43,delivery:"off_screen"};
  n.cues=[cue];
  const p=projectDialogue(n.cues);
  n.dialogueProjection=p.dialogueProjection;n.prompt+="\n"+p.tag;
  let r=checkHandoff(w);
  assert.ok(r.valid,JSON.stringify(r.errors));
  assert.deepEqual(r.recheckCues,[{shotId:"s2",nodeId:n.id,cueId:"D1",track:"dialogue",nodeWindow:[15,43],
    timelineWindow:[87,115],parts:[{candidateId:"A",segmentId:"cut1",timelineWindow:[87,115],sourceWindow:[27,55]}]}]);
  cue.endFrame=80;r=checkHandoff(w);
  assert.ok(has(r.needsReview,"CUE_SPLICE"));
  assert.deepEqual(r.recheckCues[0].parts.map(p=>p.sourceWindow),[[27,84],[24,32]]);
  n.timing.headFrames=20;cue.allowHandle=true;r=checkHandoff(w);
  assert.ok(has(r.needsReview,"HANDLE_REVIEW"));
  assert.equal(r.recheckCues[0].timelineWindow,null);
  assert.deepEqual(r.recheckCues[0].parts,[]);
});

test("精确到候选时，等长错位一帧、同镜换源、跨镜挪用都会失败",()=>{
  const w=station();w.video=video(w);
  const n=w.video.nodes[1];n.endFrame=144;n.timing={headFrames:12,editFrames:72,tailFrames:0};n.candidateId="A";
  const m=structuredClone(n);m.id="Vb";m.prompt=m.prompt.replace(n.id,m.id);m.candidateId="B";
  m.startFrame=144;m.endFrame=192;m.timing={headFrames:24,editFrames:48,tailFrames:0};
  w.video.nodes.splice(2,0,m);
  const r=checkHandoff(w);assert.ok(r.valid,JSON.stringify(r.errors));
  n.timing.headFrames--;rejects(w,"VIDEO_SOURCE");
  n.timing.headFrames++;n.candidateId="B";rejects(w,"VIDEO_SOURCE");
  n.candidateId="look";rejects(w,"VIDEO_CANDIDATE");
});

test("冻结的来源范围发现项目和交付共同漏场、等数换镜、重复与顺序错",()=>{
  const missing=work();missing.project.episodes[0].scenes.pop();missing.project.shots.pop();
  missing.delivery.shots.pop();missing.delivery.totalFrames=192;
  rejects(missing,"BASELINE_MISMATCH");
  for(const change of [w=>w.delivery.shots[1].id="s4",w=>w.delivery.shots[1].id="s3",
    w=>[w.delivery.shots[0].id,w.delivery.shots[1].id]=["s2","s1"]]) {
    const w=work();change(w);
    const r=checkHandoff(w);assert.equal(r.valid,false);assert.equal(r.coverageComplete,false);
  }
  const none=work();delete none.baseline;
  const result=checkHandoff(none);
  assert.equal(result.valid,true);assert.equal(result.coverageComplete,false);assert.ok(has(result.needsReview,"BASELINE_MISSING"));
});

test("局部交接在本地帧0起算，留出两端镜外复核，不把未选场次算作漏交",()=>{
  const w=work();w.sceneIds=["Scene2"];w.delivery=work(["s2"],[0,120]).delivery;
  w.changedShotIds=["s2"];
  const r=checkHandoff(w);
  assert.ok(r.valid && r.coverageComplete && r.partial,JSON.stringify(r.errors));
  assert.deepEqual(r.shots.map(x=>x.shotId),["s2"]);
  assert.deepEqual(r.recheckCuts.map(c=>[c.fromShotId,c.toShotId,c.frame]),[["s1","s2",0],["s2","s3",120]]);
  assert.deepEqual(r.retainShotIds,[]);
  rejects({...w,sceneIds:["unknown"]},"SCOPE");
  rejects({...w,shotIds:["s2"]},"SCOPE");
  rejects({...w,sceneIds:[]},"SCOPE");
});

for(const [label,code,update] of [
  ["用不合契约的剪辑标识","TIMELINE_CONTRACT",(w,s)=>s[0].shotId="S1"],
  ["计划声明已经导出","TIMELINE_CONTRACT",w=>w.timeline.planningBoundary.exportsTimeline=true],
  ["缺剪辑计划来源","TIMELINE_CONTRACT",w=>delete w.timeline.storyboardRef],
  ["伪造时间线字段","TIMELINE_CONTRACT",w=>w.timeline.mediaVerified=true],
  ["异帧率","FRAME_RATE",w=>w.timeline.frameRate.numerator=25],
  ["切点串镜","SHOT_RANGE",(w,s)=>{s[0].timelineRange.durationFrames++;s[1].timelineRange.durationFrames--;s[1].timelineRange.startFrame++;}],
  ["超源长","SOURCE_BOUNDS",(w,s)=>s[1].sourceRange.startFrame++],
  ["隐式变速","SEGMENT_DURATION",(w,s)=>s[1].sourceRange.durationFrames--],
  ["无关变速","RETIME_TARGET",w=>w.retimeSegmentIds=["missing"]],
  ["错候选","BINDING_SHOT",w=>w.bindings[1].candidateId="look"],
  ["同一绑定两条候选","BINDING_DUPLICATE",w=>w.bindings.push({...w.bindings[1],candidateId:"B"})],
  ["多段与单段采用冲突","ADOPTION_CONFLICT",w=>Object.assign(w.project.candidates[1],{adopted:true,adoptedWindow:{startFrame:12,endFrame:84}})],
  ["单段与镜头表冲突","ADOPTION_CONFLICT",w=>Object.assign(w.project.candidates[0],{adopted:true,adoptedWindow:{startFrame:1,endFrame:72}})],
  ["镜头规格错版","SHOT_REVISION",(w,s)=>s[0].shotSpecRef.version++],
  ["未知选中候选","BINDING_UNKNOWN",w=>w.bindings[1].candidateId="unknown"],
  ["媒体暂无回流","SELECTION_NO_MEDIA",w=>w.project.candidates[0].media=null],
  ["未支持的合成轨","CUT_ONLY",w=>w.timeline.tracks[0].trackType="overlay"],
  ["错误的评审范围","REVIEW_SCOPE",w=>w.review=review(["s2","s1","s4"])],
  ["空的合片上文","INPUT",w=>w.project=null],
  ["无声忽略字段","INPUT",w=>w.generated=true],
]) test("拒绝"+label,()=>{const w=station();update(w,w.timeline.tracks[0].segments);rejects(w,code);});

test("声明变速、过期采用及整镜豁免必须继续复核，旧备选不冒充当前选片",()=>{
  const w=station();w.timeline.tracks[0].segments[1].sourceRange.durationFrames--;
  w.retimeSegmentIds=["cut1"];w.review=review(["s1","s2","s3"]);w.review.reviews[1].status="not_applicable";
  w.project.shots[0].revision=2;w.timeline.tracks[0].segments[0].shotSpecRef.version=2;
  const r=checkHandoff(w);assert.ok(r.valid,JSON.stringify(r.errors));
  for(const code of ["RETIME_REVIEW","REVIEW_EXEMPT","STALE_SELECTION"])assert.ok(has(r.needsReview,code),code);
  assert.equal(r.reviewComplete,false);
  assert.ok(!r.retainShotIds.includes("s1"));
});

test("G5 只给源时长也要对照交付，给出最终坐标后检查区间与镜号",()=>{
  const w=work();w.video=video(w);w.review=review(["s1","s2","s3"]);
  const r=checkHandoff(w);assert.equal(r.valid,true,JSON.stringify(r.errors));
  assert.equal(r.reviewComplete,true);
  const node=w.video.nodes[1];node.startFrame++;node.endFrame++;
  rejects(w,"VIDEO_CUT");
  delete node.startFrame;delete node.endFrame;node.timing.editFrames++;
  rejects(w,"VIDEO_DURATION");
  node.timing.editFrames--;node.shotId="s4";
  rejects(w,"VIDEO_SCOPE");
});

test("未核验生成入口不能扩大已有媒体的局部返修范围",()=>{
  const w=station();w.video=video(w);w.changedShotIds=["s2"];
  const r=checkHandoff(w);
  assert.ok(has(r.needsReview,"MODE_UNKNOWN"));
  assert.deepEqual(r.retainShotIds,["s1","s3"]);
  assert.equal(r.mediaVerified,false);
  w.review=review(["s1","s2","s3"]);w.review.reviews[2].status="unknown";
  assert.deepEqual(checkHandoff(w).retainShotIds,["s1"]);
});

test("没有时间线时直接核对单条采用，资产修订触发实际消费者与切点",()=>{
  const w=work();w.project.assets.push({id:"umbrella",role:"prop",revision:2});
  const used=[{assetId:"umbrella",revision:1}];
  w.project.shots[1].assets=used;
  w.project.candidates.push({...candidate("A","s2",144),assetInputs:used,adopted:true,adoptedWindow:{startFrame:12,endFrame:132}});
  const r=checkHandoff(w);
  assert.ok(r.valid,JSON.stringify(r.errors));assert.deepEqual(r.affectedShotIds,["s2"]);
  assert.deepEqual(r.recheckCuts.map(c=>c.frame),[72,192]);assert.ok(has(r.needsReview,"STALE_SELECTION"));
  w.project.candidates[0].adoptedWindow.endFrame--;
  rejects(w,"SEGMENT_DURATION");
});

test("字段级影响只触及消费该字段的镜。缺失依赖、旧修订和只按资产通知时保守复查",()=>{
  const w=station();
  w.project.assets.push({id:"umbrella",role:"prop",revision:1});
  for(const row of [...w.project.shots,...w.project.candidates]) {
    if((row.shotId ?? row.id)!=="s3") (row.assets ?? row.assetInputs).push({assetId:"umbrella",revision:1});
  }
  w.impact={format:"cineweave-change-impact",canonical:false,
    artifacts:["umbrella","s1","s2","s3"].map(id=>({id,revision:1,dependencyCoverage:"complete"})),
    dependencies:[{source:"umbrella",sourceRevision:1,consumer:"s1",paths:["/canopy"]},
      {source:"umbrella",sourceRevision:1,consumer:"s2",paths:["/handle"]}],
    changes:[{source:"umbrella",fromRevision:1,toRevision:2,paths:["/handle/color"],reason:"只改伞柄颜色"}]};
  const r=checkHandoff(w);
  assert.ok(r.valid,JSON.stringify(r.errors));
  assert.deepEqual(r.affectedShotIds,["s2"]);assert.deepEqual(r.retainShotIds,["s1","s3"]);
  const noOp=structuredClone(w);Object.assign(noOp.impact.changes[0],{before:"青",after:"青"});
  assert.deepEqual(checkHandoff(noOp).affectedShotIds,[]);
  for(const change of [x=>x.impact.dependencies.shift(),x=>x.impact.artifacts[1].revision++,
    x=>x.impact.artifacts[1].dependencyCoverage="unknown",x=>x.changedAssetIds=["umbrella"]]) {
    const copy=structuredClone(w);change(copy);
    assert.deepEqual(checkHandoff(copy).affectedShotIds,["s1","s2"]);
  }
});

test("同一源文件可按镜分段，定位或帧长冲突不可静默合并，待选旧版保留原始输入",()=>{
  const w=station(), [one,two]=w.project.candidates;
  two.media={...one.media,totalFrames:144}; one.media.totalFrames=144;
  w.bindings[1].mediaId=w.bindings[0].mediaId;
  const s=w.timeline.tracks[0].segments;
  s[1].mediaId=s[0].mediaId;s[1].sourceRange.startFrame=72;
  assert.ok(checkHandoff(w).valid);
  two.media.totalFrames++;rejects(w,"BINDING_MEDIA");two.media.totalFrames--;
  const old=candidate("old","s1",100);
  w.project.candidates.push(old);one.inputRevision=2;w.project.shots[0].revision=2;s[0].shotSpecRef.version=2;
  const r=checkHandoff(w);
  assert.ok(r.valid);assert.ok(r.retainShotIds.includes("s1"));
  assert.ok(r.shots[0].candidates.find(c=>c.id==="old").stale);
  assert.ok(!has(r.needsReview,"STALE_SELECTION"));
});

test("CLI 只读逐个指定的 JSON，重复键、重复参数、未知参数与非 JSON 输入拒绝",t=>{
  const dir=mkdtempSync(join(tmpdir(),"cw-handoff-"));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const input=work(), args=[];
  for(const [key,value] of Object.entries(input)) {
    const file=join(dir,key+".json");writeFileSync(file,JSON.stringify(value));args.push("--"+key,file);
  }
  const run=(...args)=>spawnSync(process.execPath,[fileURLToPath(new URL("scripts/check-handoff.mjs",root)),...args],{encoding:"utf8"});
  const result=run(...args);
  assert.equal(result.status,2,result.stderr);assert.equal(JSON.parse(result.stdout).valid,true);
  assert.equal(run(...args,...args.slice(0,2)).status,1);
  assert.equal(run(...args,"--invented","url").status,1);
  writeFileSync(args[1],'{"projectId":"a","projectId":"b"}');
  assert.equal(run(...args).status,1);assert.match(run(...args).stderr,/duplicate/iu);
  let reads=0;Object.defineProperty(input,"extra",{get(){reads++;}});
  rejects(input,"INPUT");assert.equal(reads,0);
});
