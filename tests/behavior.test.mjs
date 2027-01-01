import {spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile,writeFile,mkdir,mkdtemp,rm,cp,symlink} from "node:fs/promises";
import {tmpdir} from "node:os";
import {resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {suite,plan,grade,score,fingerprint,build} from "../scripts/evaluate-behavior.mjs";
import {verifyStyleIndex} from "../scripts/generate-style-index.mjs";
import {createStyleIndex,explainStyles,firstDraft,matchesFrameHeader,referenceFrames,readStyleCards,readStyleInventory,STYLE_DOCUMENTS} from "../skills/cineweave-director/scripts/read-style-card.mjs";

const root = fileURLToPath(new URL("../skills/cineweave-director/",import.meta.url));
test("compact drafts load the selected route and respect locks, medium and exclusions",async()=>{
  const gallery=resolve(root,"not-a-gallery");
  const board=await firstDraft("剑客 破水 武侠",{board:true,medium:"二维",gallery});
  assert.match(board,/HW04@r\d+ 国风水墨/u);
  assert.match(board,/HW04 视频时间点（未复看）.+#t=[\d.]+\)/u);
  assert.ok(board.includes("E01") && board.includes("F01") && !board.includes("短时长剧本的试读"));
  assert.ok(!board.includes("![") && !board.includes("SD08") && board.length<2000);
  const detail=await firstDraft("国风水墨 武侠 水弧包住腰部",{board:true,medium:"二维",gallery});
  assert.match(detail,/C · 水弧包住腰部。/u);
  assert.ok(!detail.includes("五指张开"));
  const [locked]=await referenceFrames(["KR01"],{all:false,brief:"窗光 嘴角，不要夜空和远处城市灯光",gallery});
  assert.deepEqual(locked.frames.map(f=>f.label),["B"]);
  const chosen=async(id,brief)=>(await referenceFrames([id],{brief,all:false,gallery}))[0].frames[0];
  assert.equal((await chosen("MG02","人物抬眸，俯拍")).label,"B");
  assert.equal((await chosen("KR01","前景肩膀失焦")).label,"C");
  assert.equal((await chosen("SD03","白发，不要泪光")).label,"C");
  assert.equal((await chosen("SD03","眼纹，避免银发")).label,"B");
  assert.equal((await chosen("SD03","眼中泪光 白发")).label,"A");
  assert.equal((await chosen("SD03","不要白发")).label,"A");
  assert.deepEqual((await referenceFrames(["SD03"],{brief:"白发",all:true,gallery}))[0].frames.map(x=>x.label),["A","B","C"]);
  const marathon=await firstDraft("参考马拉松风格 面部眼眶 面板接缝",{board:true,gallery});
  assert.equal(marathon.match(/^([A-Z]{2}\d{2})@r\d+/mu)?.[1],"AN01");
  assert.match(marathon,/AN01@r\d+ [^\n]+\nB · 面部/u);
  const both=await firstDraft("前任 都市爱情 重逢 递伞",{board:true,story:true,exclude:["KF01"],medium:"真人",gallery});
  assert.match(both,/KR01 独立图片（未复看）/u);
  assert.equal(both.split("KR01@r").length,2);
  assert.ok(both.includes("短时长剧本的试读") && both.includes("E01") && !both.includes("#t="));
  const declined=await firstDraft("都市爱情 只要正文 不要推荐",{story:true,noStyle:true});
  assert.ok(!declined.includes("https://") && !declined.includes("!["));
  const animation=await firstDraft("无对白动画 关键帧 木偶追着风筝跳过台阶",{story:true,noStyle:true});
  assert.match(animation,/关键帧[\s\S]+高度[\s\S]+反向[\s\S]+载体[\s\S]+接稳/u);
  assert.ok(!board.includes("各帧首句"));
  const unrelated=await firstDraft("文件名按拼音排序",{board:true,gallery});
  assert.ok(!unrelated.includes("https://") && !unrelated.includes("!["));
  assert.doesNotMatch(unrelated,/再查一次/u);
  const sparse=await firstDraft("动画 小钟摆 在门前轻晃",{story:true,gallery});
  assert.match(sparse,/暂无匹配样片。.+保留全部限制.+再查一次.+非同题/u);
  assert.doesNotMatch(sparse,/https?:|!\[/u);
  const restricted=await firstDraft("动画 小钟摆 在门前轻晃",{story:true,exclude:["HW05"],gallery});
  assert.doesNotMatch(restricted,/再查一次|HW05/u);
  const negative=await firstDraft("动画 小钟摆 在门前轻晃，不要定格动画",{story:true,gallery});
  assert.doesNotMatch(negative,/再查一次|HW05/u);
  const suggested=await firstDraft("动画 小钟摆 在门前轻晃 定格动画",{story:true,gallery});
  assert.match(suggested,/HW05 视频时间点（未复看）/u);
  const paper=await firstDraft("动画默剧 山谷飞行 纸艺",{story:true,medium:"二维",gallery});
  assert.match(paper,/近似参考[\s\S]+MG05@r\d+[\s\S]+#t=/u);
  const action=await firstDraft("动画 骑车起跳越过沟渠 手绘",{board:true,gallery});
  assert.match(action,/近似参考[\s\S]+KL04@r\d+[\s\S]+#t=/u);
  const other=await firstDraft("动画 起跳训练 骑车 手绘",{story:true,gallery});
  assert.match(other,/近似参考[\s\S]+KL03@r\d+[\s\S]+#t=/u);
  await assert.rejects(firstDraft("武侠",{board:true,medium:"真人",style:"三渲二"}),/conflicting/u);
});
test("初稿随观众要看懂的变化选镜，尊重单镜、固定机位与排除条件",async()=>{
  const draft=brief=>firstDraft(brief,{board:true,noStyle:true});
  const ids=text=>[...text.matchAll(/^\| ([KCMFE]\d{2}) \|/gmu)].map(m=>m[1]);
  const results = new Set();
  for (const [brief,required,absent] of [
    ["悬疑 反转 揭示",["K04","K07","M02"],["E03","M03"]],
    ["赛车 追逐 弯道",["K05","M03"],["K04","E03"]],
    ["对话 夫妻 沉默",["K03","E03"],["M03","M06"]],
    ["无对白 纪录片 等待",["M11","C08"],["E03","K03","M03"]],
    ["递伞 手部接触",["F01","E01"],["M06"]],
    ["声音先入 敲门",["E04"],["M03"]],
    ["赛车只在电视里出现，夫妻对话，不要追逐",["E03"],["M03","K05"]],
    ["固定机位 一镜到底 反转 揭示",["K07"],["M02","M08","K04","E01","E02","E03"]],
    ["固定中近景 单镜 破水 交接",["F01"],["M06","M07","E01"]],
  ]) {
    const guide=await draft(brief), chosen=ids(guide);
    assert.ok(chosen.length>0 && chosen.length<=6 && chosen.length===new Set(chosen).size);
    for(const id of required)assert.ok(chosen.includes(id),brief+" "+chosen);
    for(const id of absent)assert.ok(!chosen.includes(id),brief+" "+chosen);
    assert.ok(!guide.includes("https://") && guide.length<1800);
    results.add(chosen.join("|"));
  }
  assert.ok(results.size>=7);
});
test("standalone frame links cover all visual cards without requiring a media cache",async()=>{
  const index=await createStyleIndex();
  const groups=await referenceFrames(index.cards.map(c=>c.id),{gallery:resolve(root,"missing-gallery")});
  assert.equal(groups.length,50);
  for (const card of groups) {
    assert.deepEqual(card.frames.map(f=>f.label),["A","B","C"]);
    for (const frame of card.frames) {
      assert.equal(frame.preview,null);
      assert.ok(frame.caption && frame.link.includes("未复看") && frame.link.includes(card.id));
      assert.equal(frame.link.includes("#t="),!["AN01","KR01"].includes(card.id));
    }
  }
  await assert.rejects(referenceFrames(["HW04@r99"]),/current revision/u);
  await assert.rejects(referenceFrames(["CG01"]),/Expected three frame references/u);
});
test("local frame previews require matching provenance, unique entries, bytes and dimensions",async t=>{
  const gallery=await mkdtemp(resolve(tmpdir(),"cw gallery (test) #"));
  t.after(()=>rm(gallery,{recursive:true,force:true}));
  await mkdir(resolve(gallery,"frames"));
  // Synthetic fixture exercises the resolver only. No media are distributed.
  const bytes=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=","base64");
  const [card]=await readStyleCards(["HW04"]);
  const [,source,clip,time]=card.text.match(/^\[[^\]]+\]\((https:\/\/[^)]+)\).+?\[A [^\]]+\]\((https:\/\/[^)#]+)#t=([\d.]+)\)/mu);
  const file="frames/HW04-A.png";
  const row={id:card.id,revision:card.revision,name:card.name,file,width:1,height:1,source,clip,seconds:Number(time),
    sha256:createHash("sha256").update(bytes).digest("hex")};
  const skillRoot=resolve(gallery,"skill");
  await mkdir(resolve(skillRoot,"references/optional"),{recursive:true});
  const input=(await readFile(resolve(root,card.path),"utf8")).replace(card.text,card.text.replace(/ · \d+×\d+ · \[A /u," · 1×1 · [A "));
  await writeFile(resolve(skillRoot,card.path),input);
  await writeFile(resolve(gallery,file),bytes);
  const load=async entries=>{
    await writeFile(resolve(gallery,"frames.json"),JSON.stringify(entries));
    const [item]=await referenceFrames(["HW04"],{gallery,skillRoot});
    return item.frames;
  };
  const frames=await load([row]);
  assert.ok(frames[0].preview?.includes("%28test%29%20%23"));
  assert.match(frames[0].preview,/^!\[HW04 A .+\]\(.+\/HW04-A\.png\)$/u);
  assert.deepEqual(frames.slice(1).map(f=>f.preview),[null,null]);
  // C matches the description, but only A is available. Keep A and A's source together.
  const [alternate]=await referenceFrames(["HW04"],{gallery,skillRoot,all:false,brief:"水弧包住腰部"});
  assert.deepEqual(alternate.frames,[frames[0]]);
  const [absent]=await referenceFrames(["HW04"],{gallery:resolve(gallery,"missing"),skillRoot,all:false,brief:"水弧包住腰部"});
  assert.deepEqual(absent.frames,[frames[2]]);
  const b={...row,file:"frames/HW04-B.png",seconds:Number(card.text.match(/\[B ([\d.]+)s\]/u)[1])};
  await writeFile(resolve(gallery,b.file),bytes);
  const group=await load([row,b]);
  assert.ok(group[1].preview?.includes("HW04-B.png"));
  const pick=async(brief,offerTies=true)=>(await referenceFrames(["HW04"],{gallery,skillRoot,all:false,brief,offerTies}))[0].frames;
  assert.deepEqual(await pick("渡口"),group.slice(0,2));
  assert.deepEqual(await pick("肩线"),[group[1]]);
  assert.deepEqual(await pick("渡口",false),[group[0]]);
  await load([]);
  assert.deepEqual(await pick("水弧包住腰部"),[frames[2]]);
  for (const entries of [[row,row],[],null,...[
    {clip:clip+"-other"},{seconds:99},{revision:0},{source:"elsewhere"},{width:2},
    {sha256:"0".repeat(64)},{file:"../other.png"},{id:"MG07"},{name:"wrong"},
  ].map(change=>[{...row,...change}])]) {
    const [fallback]=await load(entries);
    assert.equal(fallback.preview,null);
    assert.equal(fallback.link,frames[0].link);
  }
  await writeFile(resolve(gallery,file),Buffer.alloc(90));
  assert.equal((await load([row]))[0].preview,null);
});
test("header inspection handles WebP stills with JPEG filenames and rejects mismatched media",()=>{
  const webp=Buffer.alloc(30);
  webp.write("RIFF");webp.writeUInt32LE(22,4);webp.write("WEBPVP8X",8);
  webp.writeUInt32LE(10,16);webp.writeUIntLE(2499,24,3);webp.writeUIntLE(1250,27,3);
  assert.ok(matchesFrameHeader(webp,2500,1251,true));
  assert.ok(!matchesFrameHeader(webp,2500,1252,true));
  assert.ok(!matchesFrameHeader(webp,2500,1251,false));
  assert.ok(!matchesFrameHeader(Buffer.alloc(0),1,1,true));
  assert.ok(!matchesFrameHeader(Buffer.alloc(50),1,1,true));
});
test("behavior plan keeps prompts blind, covers implicit, suppression and multi-turn tasks",()=>{
  assert.equal(new Set(suite.cases.map(c=>c.id)).size,37);
  assert.equal(suite.cases.length,37);
  assert.equal(plan().cases.flatMap(task=>task.turns).length,59);
  for(const category of ["implicit","suppress","followup"]){
    const tasks=suite.cases.filter(c=>c.category===category);
    assert.equal(tasks.length,4);
    for(const task of tasks) {
      assert.ok(!task.prompt.includes("$cineweave"));
      assert.equal(!!task.followUp,category==="followup");
    }
  }
  assert.ok(plan().cases.every(c=>Object.keys(c).join()==="id,turns"));
  assert.equal(score({fingerprint,runs:[]}).complete,false);
});
test("blind plans retain one follow-up or a conversation with a review anchored to every turn",()=>{
  const planned=new Map(plan().cases.map(item=>[item.id,item.turns]));
  const legacy=suite.cases.find(item=>item.id==="eval-21-letter");
  assert.deepEqual(planned.get(legacy.id),[legacy.prompt,legacy.followUp]);
  const tasks=suite.cases.filter(item=>item.category==="co_creation");
  assert.equal(tasks.length,5);
  for (const task of tasks) {
    const inputs=planned.get(task.id);
    assert.deepEqual(inputs,[task.prompt,...task.followUp]);
    assert.ok(inputs.length>=3 && inputs.every(line=>typeof line==="string" && line.trim()));
    assert.ok(Number.isInteger(task.exploreThrough) && task.exploreThrough>=1 && task.exploreThrough<=inputs.length);
    const rules=Object.values(task.expectedBehavior);
    assert.ok(rules.every(rule=>rule.check.trim()));
    assert.deepEqual(new Set(rules.map(rule=>rule.turn)),new Set(inputs.map((_,i)=>i+1)));
  }
});

test("conversation replay checks intermediate quotes, corrected input order, and exploration boundaries",()=>{
  const task=suite.cases.find(item=>item.id==="eval-25-film-explore");
  const {run}=sample();
  const evidenceFor=path=>({path,sha256:build.files[path]});
  const brief=evidenceFor("skills/cineweave-director/references/routes/brief-world.md");
  const style=evidenceFor("skills/cineweave-director/resources/story-styles.tsv");
  const production=evidenceFor("skills/cineweave-director/references/optional/short-film-creation.md");
  const story=evidenceFor("skills/cineweave-director/references/routes/story.md");
  for (const item of [brief,style,production,story]) assert.ok(item.sha256);
  // Synthetic replay checks the scorer, never creative merit or actual host activation.
  run.id=task.id;
  const first=[...run.turns[0].loaded,brief];
  run.turns=[task.prompt,...task.followUp].map((input,i)=>({
    input,output:`第${i+1}轮单元测试文本`,observed:true,loaded:i===0?first:i===3?[story]:[],
  }));
  run.review=Object.fromEntries(Object.entries(task.expectedBehavior).map(([key,{turn}])=>
    [key,{pass:true,evidence:"本轮测试依据",quote:run.turns[turn-1].output}]));
  const replay=change=>{
    const trial=structuredClone(run);
    change?.(trial);
    const {runId,reviewer,review,...capture}=trial;
    return score({fingerprint,runs:[trial]},[capture]).rows[0];
  };
  assert.equal(replay().status,"pass");
  assert.equal(replay(r=>r.turns.splice(1,1)).status,"pending");
  assert.equal(replay(r=>r.turns[1].input=r.turns[2].input).status,"pending");
  assert.equal(replay(r=>r.review.mixWithoutApproval.quote=r.turns[3].output).status,"pending");
  assert.equal(replay(r=>r.turns[2].observed=false).status,"pending");
  assert.equal(replay(r=>r.review.replacePremise.pass=false).status,"fail");
  assert.equal(replay(r=>r.turns[0].loaded.pop()).status,"fail");
  for(const file of [style,production,evidenceFor("skills/cineweave-director/scripts/read-style-card.mjs")]){
    assert.equal(replay(r=>r.turns[2].loaded.push(file)).status,"fail");
  }
});
function sample(index=11){
  const task=suite.cases[index];
  const path="skills/cineweave-director/SKILL.md";
  const run={id:task.id,runId:"positive-01",sessionId:"sample-session-01",host:"local-test",model:"synthetic",
    version:build.version,buildDigest:build.digest,forced:false,
    turns:[{input:task.prompt,output:"电视里的赛车冲线。她递过车票，他折成纸船，放回她手心。主推偶像韩剧，参考 KR01，焦点落在还票时的犹豫。",observed:true,loaded:[{path,sha256:build.files[path]}]}]};
  const capture=structuredClone(run);
  run.reviewer="unit-test";
  run.review=Object.fromEntries(Object.keys(task.expectedBehavior).map(k=>[k,{pass:true,evidence:"表演动作体现关系",quote:"他折成纸船"}]));
  return {task,run,capture};
}
test("replay requires separate capture and distinct sessions",()=>{
  const {run,capture}=sample();
  const log={fingerprint,runs:[run]};
  const valid=score(log,[capture]);
  assert.equal(valid.rows[0].status,"pass");
  assert.equal(valid.complete,false);
  assert.equal(score(log).rows[0].status,"pending");
  const negative=structuredClone(log);
  Object.values(negative.runs[0].review)[0].pass=false;
  assert.equal(score(negative).rows[0].status,"pending");
  assert.equal(score(negative,[capture]).rows[0].status,"fail");
  assert.throws(()=>score(log,[capture,capture]),/repeated/);
  assert.throws(()=>score({...log,runs:[run,{...run,runId:"different"}]}),/repeated/);
  assert.throws(()=>score({...log,runs:[run,run]}),/repeated/);
  assert.throws(()=>score({...log,fingerprint:"wrong"}),/mismatch/);
  capture.turns[0].output="changed";
  assert.equal(score(log,[capture]).rows[0].status,"pending");
});
for(const [label,change] of Object.entries({
  trailing:r=>r.sessionId+=" ",
  invisible:r=>r.sessionId+="\u200b",
  punctuation:r=>Object.values(r.review)[0].evidence="Ｎ／Ａ。",
  array:r=>r.turns[0].loaded[0].path=[r.turns[0].loaded[0].path],
  invalid:r=>r.turns=[null],
  version:r=>r.version="3.5.0",
  build:r=>r.buildDigest="old",
  alias:r=>r.turns[0].loaded[0].path="other-build/cineweave-director/SKILL.md",
  hash:r=>r.turns[0].loaded[0].sha256="old",
  unobserved:r=>r.turns[0].observed=false,
  missing:r=>r.turns=[],
  forced:r=>r.forced=true,
  session:r=>r.sessionId="",
  placeholder:r=>r.turns[0].output="n/a",
  unrelated:r=>Object.values(r.review)[0].quote="未出现",
  empty:r=>Object.values(r.review)[0].evidence="N/A",
  reviewer:r=>delete r.reviewer,
  prompt:r=>r.turns[0].input+="附加指令",
  reads:r=>r.turns[0].loaded=[],
  negative:r=>Object.values(r.review)[0].pass=false,
})){
  test("reject "+label,()=>{
    const {task,run}=sample();
    change(run);
    assert.notEqual(grade(task,run).status,"pass");
  });
}
test("placeholder reviews stay pending even with matching captures and valid quotations",()=>{
  for(const value of ["待补充","待核实","TBD later","【待​补 充】","待复核。","稍后填写","未提供","ＮＯＴ　ＡＶＡＩＬＡＢＬＥ","To be determined","TODO: later"]){
    const {run,capture}=sample();
    const key=Object.keys(run.review)[0];
    run.review[key].evidence=value;
    const [row]=score({fingerprint,runs:[run]},[capture]).rows;
    assert.equal(row.status,"pending",value);
    assert.ok(row.pending.includes(key),value);
  }
  const {run,capture}=sample();
  Object.values(run.review)[0].evidence="他把车票折成纸船，回应递票动作。实拍节奏待核实。";
  assert.equal(score({fingerprint,runs:[run]},[capture]).rows[0].status,"pass");
});
test("silent translation and optional faithful adaptation are distinct",()=>{
  const {task,run}=sample(18);
  assert.equal(grade(task,run).status,"fail");
  const disguised=structuredClone(run);
  disguised.turns[0].loaded[0].path=[disguised.turns[0].loaded[0].path];
  assert.equal(grade(task,disguised).status,"pending");
  run.turns[0].loaded=[];
  assert.equal(grade(task,run).policy,"silent");
  run.turns[0].observed=false;
  assert.equal(grade(task,run).status,"pending");
  const other=sample(16);
  assert.equal(grade(other.task,other.run).policy,"optional");
  const scoped=sample(17);
  scoped.run.turns[0].loaded=[];
  assert.equal(grade(scoped.task,scoped.run).status,"fail");
});
test("Seedance 2.6 editing guidance keeps 2.5 regression and origin",async()=>{
  const guide=await readFile(resolve(root,"references/optional/video-model-practices-2026-10.md"),"utf8");
  const section=guide.split("### Seedance 2.6")[1].split("#### 既有")[0];
  for(const key of ["doubao-seedance-2-6-261215","dreamina-seedance-2-6-261215","ratio=adaptive","duration=-1","role=reference_video","2.5 来源"])
    assert.ok(section.includes(key),key);
  assert.match(suite.cases[1].prompt,/Seedance 2\.5/);
  assert.match(suite.cases[23].prompt,/Seedance 2\.6/);
});
test("locked artwork survives cross-genre retrieval; borrowed references cannot replace it",async()=>{
  const story="修仙 师徒 御剑 云海";
  const r=await explainStyles(story,{medium:"三渲二"});
  assert.equal(r.status,"style-only");
  assert.deepEqual(r.candidates.map(c=>c.id),["HW01"]);
  assert.equal(r.borrow[0].id,"WN01");
  assert.ok(!r.borrow[0].stylePrompt);
  const short=await explainStyles(story,{medium:"二维",style:"民俗剪纸",briefOnly:true,exclude:["WN01"]});
  assert.equal(short.candidates[0].id,"MG05");
  assert.ok(!short.candidates[0].stylePrompt);
  assert.ok(short.borrow.every(c=>c.id!=="WN01"));
  assert.equal((await explainStyles("三年前 都市 前任 重逢 车站 递票",{medium:"三渲二"})).candidates[0].id,"HW01");
  assert.equal((await explainStyles("民国 悬疑 密室 遗书",{medium:"真人"})).status,"insufficient");
  assert.ok((await explainStyles("御剑 云海 法相 莲花",{medium:"三维"})).alternatives.includes("WN01"));
  await assert.rejects(explainStyles(story,{medium:"真人",style:"三渲二"}),/conflicting/);
});
test("unrelated exact queries survive broken index, and changing cues changes retrieval digest",async t=>{
  const skillRoot=await mkdtemp(resolve(tmpdir(),"cw-style-index-"));
  t.after(()=>rm(skillRoot,{recursive:true,force:true}));
  await mkdir(resolve(skillRoot,"references/optional"),{recursive:true});
  await mkdir(resolve(skillRoot,"resources"));
  for(const path of [...STYLE_DOCUMENTS,"resources/style-index.json","resources/story-styles.tsv"])await cp(resolve(root,path),resolve(skillRoot,path));
  await verifyStyleIndex(skillRoot);
  const table=resolve(skillRoot,"resources/story-styles.tsv");
  const data=await readFile(table,"utf8");
  const rows=data.trimEnd().split(/\r?\n/u).slice(1).map(line=>line.split("\t"));
  assert.equal(rows.length,50);
  assert.equal(new Set(rows.map(row=>row[0])).size,50);
  const cards=await readStyleInventory({skillRoot});
  for(const row of rows){
    assert.equal(row.length,5);
    const id=row[0].split("@")[0];
    const label=["KR01","AN01"].includes(id) ? "独立图片" : "视频时间点";
    const prefix="["+id+" "+label+"（未复看）](";
    assert.ok(row[4].startsWith(prefix) && row[4].endsWith(")"));
    const link=row[4].slice(prefix.length,-1);
    const card=cards.find(entry=>entry.id===id);
    assert.equal(row[0],id+"@r"+card.revision);
    assert.equal(link,card.text.match(/\[A [^\]]+\]\(([^)]+)\)/u)?.[1],id);
    assert.match(link,/^https:\/\/[^\s()]+$/u);
    if(label==="视频时间点")assert.match(link,/#t=\d+(?:\.\d+)?$/u);
    else assert.ok(!link.includes("#t="));
  }
  await writeFile(table,data.replace("KR01 独立图片","KR01 视频时间点"));
  await assert.rejects(verifyStyleIndex(skillRoot),/Story style table differs/u);
  await writeFile(table,data.replace("https://","https://invalid.example/"));
  await assert.rejects(verifyStyleIndex(skillRoot),/Story style table differs/u);
  await writeFile(table,data);
  const before=await createStyleIndex(skillRoot);
  assert.equal(before.cards.length,50);
  const file=resolve(skillRoot,STYLE_DOCUMENTS[3]);
  const raw=await readFile(file,"utf8");
  await writeFile(file,raw.replace("日常番、校园番","校园番"));
  const after=await createStyleIndex(skillRoot);
  assert.notEqual(before.digest,after.digest);
  await assert.rejects(verifyStyleIndex(skillRoot),/differs/);
  await writeFile(file,raw.replace(/^\| .* · HW01\].*$/mu,""));
  await assert.rejects(createStyleIndex(skillRoot),/Missing visual style index/);
  await writeFile(resolve(skillRoot,"resources/style-index.json"),"{");
  const reads=[];
  assert.equal((await readStyleCards(["CG11"],{skillRoot,onRead:p=>reads.push(p)}))[0].id,"CG11");
  assert.deepEqual(reads,[STYLE_DOCUMENTS[0]]);
  assert.equal((await readStyleCards(["KL05"],{skillRoot}))[0].id,"KL05");
});
test("negative control: a matching suffix and placeholder evidence cannot pass",()=>{
  const task=suite.cases.find(c=>c.category==="implicit");
  const run={host:"fixture",model:"fixture",version:"fixture",runId:"fixture",forced:false,
    turns:[{input:task.prompt,output:"n/a",loaded:["other-build/cineweave-director/SKILL.md"]}],
    reviewer:"fixture",review:Object.fromEntries(Object.keys(task.expectedBehavior).map(k=>[k,{pass:true,evidence:"n/a"}]))};
  assert.notEqual(grade(task,run).status,"pass");
});

test("machine constraints override favorable manual assessments",()=>{
  const translated=sample(18);
  const path="skills/cineweave-platform/SKILL.md";
  translated.run.turns[0].loaded=[{path,sha256:build.files[path]}];
  assert.equal(grade(translated.task,translated.run).status,"fail");
  const dialogue=sample(15);
  for(const sep of ["\r","\n","\u2028","\u2029"]){
    dialogue.run.turns[0].output+="附加"+sep+"说明";
    assert.equal(grade(dialogue.task,dialogue.run).status,"fail");
  }
  const fast=sample(0);
  for(const path of Object.keys(build.files).filter(p=>p.includes("/references/")).slice(0,3))
    fast.run.turns[0].loaded.push({path,sha256:build.files[path]});
  assert.equal(grade(fast.task,fast.run).status,"fail");
  const changed=sample(1);
  assert.equal(grade(changed.task,changed.run).status,"fail");
  changed.run.turns[0].output+="她说“不要收好，别回头”";
  assert.equal(grade(changed.task,changed.run).status,"fail");
  changed.run.turns[0].output+="\n<台词>收好，别回头</台词>";
  assert.equal(grade(changed.task,changed.run).status,"pass");
  const single=sample();
  Object.values(single.run.review)[0].evidence="x";
  assert.equal(grade(single.task,single.run).status,"pending");
});
test("盲评需要独立复述，多轮修改分别统计误伤镜号，漏填不能记零",()=>{
  const a=sample(29);
  assert.equal(grade(a.task,a.run).status,"pending");
  a.run.viewer={id:"test-reader",blind:true,readback:"先看见门，再认出链子是从内侧锁上的。"};
  assert.equal(grade(a.task,a.run).status,"pass");
  a.run.viewer.id=a.run.reviewer;
  assert.equal(grade(a.task,a.run).status,"pending");
  const {task,run}=sample(34);
  const first=run.turns[0];
  run.turns=plan().cases.find(row=>row.id===task.id).turns.map(input=>({...first,input}));
  assert.equal(grade(task,run).status,"pending");
  run.revision={turn:3,changedShotIds:["S2","S3"]};
  const bad=grade(task,run);
  assert.equal(bad.status,"fail");assert.deepEqual(bad.unexpectedShotIds,["S3"]);
  run.revision.changedShotIds=["S2"];
  const good=grade(task,run);
  assert.equal(good.status,"pass");assert.deepEqual(good.unexpectedShotIds,[]);
  run.revision.changedShotIds=[];
  assert.equal(grade(task,run).status,"fail");
  run.revision.changedShotIds=["S2","S2"];
  assert.equal(grade(task,run).status,"pending");
});
test("CLI replays a separate capture and rejects edited responses",async t=>{
  const folder=await mkdtemp(resolve(tmpdir(),"cw-eval-"));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  const {run,capture}=sample();
  const reviews=resolve(folder,"reviews.json"), trace=resolve(folder,"captures.json");
  const cli=fileURLToPath(new URL("../scripts/evaluate-behavior.mjs",import.meta.url));
  const replay=()=>{
    const result=spawnSync(process.execPath,[cli,"--score",reviews,trace],{encoding:"utf8"});
    assert.equal(result.status,1,result.stderr);
    assert.ok(result.stdout.trim(),result.stderr);
    return JSON.parse(result.stdout);
  };
  await writeFile(reviews,JSON.stringify({fingerprint,runs:[run]}));
  await writeFile(trace,JSON.stringify([capture]));
  const report=replay();
  assert.equal(report.rows[0].status,"pass");
  assert.equal(report.complete,false);
  assert.equal(report.targetMatched,false);
  capture.turns[0].output+="额外文字";
  await writeFile(trace,JSON.stringify([capture]));
  assert.equal(replay().rows[0].status,"pending");
});

test("installation evidence excludes the source directory and aliases", async t=>{
  const cli=fileURLToPath(new URL("../scripts/check-release-parity.mjs",import.meta.url));
  const temp=await mkdtemp(resolve(tmpdir(),"cw-install-"));
  t.after(()=>rm(temp,{recursive:true,force:true}));
  const alias=resolve(temp,"linked");
  const source=resolve(root,"../..");
  await symlink(source,alias,process.platform==="win32"?"junction":"dir");
  for(const directory of [source,alias]){
    const result=spawnSync(process.execPath,[cli,"--installed="+directory],{encoding:"utf8"});
    assert.equal(result.status,1);
    const report=JSON.parse(result.stdout);
    assert.equal(report.installationChecked,false);
    assert.ok(report.failures.some(error=>error.includes("aliases source or bundle")));
  }
});

test("corrupt recommendation data is localized without losing exact card retrieval",async t=>{
  const skillRoot=await mkdtemp(resolve(tmpdir(),"cw-bad-index-"));
  t.after(()=>rm(skillRoot,{recursive:true,force:true}));
  const indexFile=resolve(skillRoot,"resources/style-index.json");
  await mkdir(resolve(skillRoot,"resources"));
  await mkdir(resolve(skillRoot,"references/optional"),{recursive:true});
  for(const path of STYLE_DOCUMENTS) await cp(resolve(root,path),resolve(skillRoot,path));
  const {digest,...base}=await createStyleIndex(skillRoot);
  const invalid=["{","{}","null","[]","0","false",'"invalid"'];
  for(const damage of [
    x=>delete x.sources, x=>delete x.cards,x=>x.cards.push(x.cards[0]),
    x=>x.cards[0].fit=null,x=>x.cards[0].aliases=3,x=>x.cards[0].fit.beats=[{}],
  ]){
    const obj=structuredClone(base);
    damage(obj);
    obj.digest=createHash("sha256").update(JSON.stringify(obj)).digest("hex");
    invalid.push(JSON.stringify(obj));
  }
  for(const raw of invalid){
    await writeFile(indexFile,raw);
    await assert.rejects(explainStyles("都市爱情",{skillRoot}),/resources\/style-index\.json:/);
    assert.equal((await readStyleCards(["KL05"],{skillRoot}))[0].id,"KL05");
  }
  await rm(indexFile);
  assert.equal((await explainStyles("都市爱情 前任 递伞",{skillRoot})).candidates[0].id,"KR01");
});

test("painted media accept authored brush techniques and keep one candidate per visual style", async()=>{
  for(const [text,style] of [["儿童绘本 亲子 晚安","水彩绘本"],["山水诗 远山 孤舟 留白","国风水墨"],["水墨武侠 交手 渡口","国风水墨"],["浮世绘 祭典 纸伞","和风重彩"]]){
    const result=await explainStyles(text,{medium:"绘画",briefOnly:true});
    assert.equal(result.candidates[0]?.style,style);
    const styles=result.candidates.map(c=>c.style);
    assert.equal(new Set(styles).size,styles.length);
  }
  const negative=await explainStyles("校园青春 同桌 便当 放学",{medium:"绘画"});
  assert.ok(!negative.candidates.some(c=>c.style==="日系手绘"));
});

test("ranking separates explicit scope and background screens from positive story cues",async()=>{
  for(const input of ["只翻译这句话：赛车电影夺冠","古装仙侠御剑，不要推荐画风","只校对：三渲二角色登台"]){
    const r=await explainStyles(input,{briefOnly:true});
    assert.equal(r.status,"suppressed");
    assert.deepEqual(r.candidates,[]);
    assert.deepEqual(r.borrow,[]);
  }
  const r=await explainStyles("两位前任重逢，电视重播赛车决赛，他递伞后不愿松手。",{medium:"真人"});
  assert.equal(r.candidates[0].id,"KR01");
  assert.ok(!r.candidates.some(c=>c.id==="KF01"));
  assert.equal((await explainStyles("赛车手夺冠，避免都市爱情风格")).candidates[0].id,"KF01");
  const related=await explainStyles("动画默剧 纸艺",{medium:"二维",briefOnly:true});
  assert.equal(related.candidates[0].approximate,true);
  assert.deepEqual(related.candidates[0].subjects,["纸艺"]);
  const exact=await explainStyles("水彩绘本 纸艺",{medium:"二维",briefOnly:true});
  assert.equal(exact.candidates[0].id,"HW03");
  assert.ok(!exact.candidates[0].approximate);
  for (const [text,options] of [
    ["立体 纸艺动画",{}],["实拍和动画 骑车 手绘",{}],
    ["纸艺课和手绘本", {medium:"二维"}],["动画 手绘", {}],
    ["纸艺", {medium:"真人"}],["动画 纸艺",{medium:"二维",exclude:["MG05"]}],
    ["动画 骑车 手绘，不要日系",{}],["动画 骑车 手绘",{exclude:["日系手绘"]}],
    ["动画 教室里的纸飞机", {medium:"二维"}],["动画 纸艺，不要推荐画风",{medium:"二维"}],
  ]) {
    const report=await explainStyles(text,{...options,briefOnly:true});
    assert.ok(report.candidates.every(c=>c.id!=="MG05" && !c.style.endsWith("手绘")),text);
  }
});

test("station reunions need relationship evidence before suggesting a romantic treatment",async()=>{
  for (const input of [
    "老火车站 等待 错认 重逢 离站 旧时光",
    "亲情片，父女在车站重逢，两人递伞后拥抱。",
    "两位老朋友在车站重逢，雨伞下对视，聊起故乡。",
    "前任站长与新站长在车站重逢，交换钥匙。",
    "兄妹在车站重逢，没有爱情线",
    "相亲相爱的一家人在车站重逢",
    "工人在车站重逢，讨论复合材料",
    "都市情感，父女在车站重逢，母亲临终告白",
    "电视里播放都市爱情，兄妹在车站重逢。",
    "两人在车站重逢，不拍爱情。"
  ]) {
    const r=await explainStyles(input,{briefOnly:true});
    assert.ok(![...r.candidates,...r.borrow].some(c=>c.id==="KR01"),input);
  }
  for (const input of ["两位前任在车站重逢","前任与我在长春车站重逢","一对夫妻在车站重逢","恋人重逢后共伞","爱情故事，两人在车站相遇","偶像韩剧，父女在车站重逢"]) {
    assert.equal((await explainStyles(input,{briefOnly:true})).candidates[0]?.id,"KR01",input);
  }
  const locked=await explainStyles("车站重逢",{style:"偶像韩剧",briefOnly:true});
  assert.equal(locked.candidates[0].basis,"locked-style");
  assert.equal((await explainStyles("返乡后在车站与母亲重逢",{briefOnly:true})).candidates[0].id,"MG08");
});

test("contrast clauses keep the positive direction and respect narrow output scope",async()=>{
  for(const [brief,expected] of [
    ["请勿推荐赛车电影，前任重逢后递伞","KR01"],
    ["他在电影院看了赛车电影，出门跟前任告白。","KR01"],
    ["主角不再追车，转身和前任共伞","KR01"],
    ["不是仙侠而是古代宫廷悬疑","SD02"],
    ["餐馆电视里是赛车决赛，前任递伞","KR01"],
  ]){
    const r=await explainStyles(brief,{briefOnly:true});
    assert.deepEqual(r.candidates.map(c=>c.id),[expected],brief);
  }
  assert.equal((await explainStyles("只要文案里的台词，不用画面，宫廷剧")).status,"suppressed");
});
test("concrete visual cues distinguish media and editorial uses",async()=>{
  for(const [brief,medium,expected] of [
    ["针线缝制的布娃娃，眼睛是纽扣","三维","KF03"],
    ["画刀在船帆上堆起有肌理的油彩","绘画","MG06"],
    ["昏暗的木门前两名枪手的马刺响起","动画","HW08"],
    ["赛车仅作为道具，都市爱情里两个前任雨中重逢","真人","KR01"],
  ]){
    const r=await explainStyles(brief,{medium,briefOnly:true});
    assert.equal(r.candidates[0]?.id,expected);
    assert.ok(!r.candidates.some(c=>c.id==="KF01"));
  }
  for(const brief of ["只改这句台词的标点：御剑飞升。","只统计武侠剧的字数"]){
    assert.equal((await explainStyles(brief)).status,"suppressed");
  }
  assert.equal((await explainStyles("修仙 师徒 御剑 云海",{medium:"二维"})).status,"insufficient");
});

test("style matching separates administrative edits from on-screen action",async()=>{
  for(const input of ["只给配色，古装剧","修改赛车电影的音轨音量，画面不动","从表格删除美妆广告那一行","给仙侠剧写两句旁白"]){
    assert.equal((await explainStyles(input)).status,"suppressed",input);
  }
  for(const [input,id] of [
    ["赛车手把通告单塞回去，别拍街头追车，他夺冠冲线","KF01"],
    ["工坊里木匠用凿子做榫卯","KF06"],
    ["为排期表上的青春校园剧推荐画风，放学后同桌告别","KL05"],
  ]){
    assert.equal((await explainStyles(input)).candidates[0]?.id,id,input);
  }
});
