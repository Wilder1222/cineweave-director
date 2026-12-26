import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {validatePayload} from '../scripts/validate-output.mjs';
import {adaptStudioInput,validateStudioTask,traceShotEdit,checkTaskFreshness} from '../skills/cineweave-director/scripts/adapt-studio-input.mjs';
const fixture=()=>JSON.parse(fs.readFileSync(new URL('./fixtures/studio-director-input.json',import.meta.url)));
const hash=s=>createHash('sha256').update(s).digest('hex');
const opts=x=>({projectId:x.project_id,taskId:'task.fixture',shotIds:['shot.001']});
const schema=stem=>fileURLToPath(new URL('../skills/cineweave-director/resources/contracts/schemas/'+stem+'.schema.json',import.meta.url));
const rejected=(fn,code)=>assert.throws(fn,e=>e.code===code);
test('actual Studio fixture becomes schema-valid authoring task, not complete binding/media',async()=>{
 const x=fixture(),before=JSON.stringify(x);const t=adaptStudioInput(x,opts(x));
 for(const [name,payload] of [['studio-director-input',x],['studio-shot-task',t]]){const r=await validatePayload(schema(name),payload);assert.equal(r.valid,true,JSON.stringify(r.errors));}
 assert.equal(t.status,'authoring_required');assert.equal(t.shots[0].design,null);assert.ok(t.authoringRequired.includes('performanceState'));assert.ok(t.authoringRequired.includes('camera'));assert.equal(t.productionReady,false);assert.equal(t.sourceAuthorityVerified,false);assert.equal(t.mediaBytesVerifiedByConsumer,false);assert.equal(JSON.stringify(x),before);
 assert.equal(JSON.stringify(t.sourceRefs.cast),JSON.stringify(x.cast));assert.equal(t.sceneContent.title,x.title);
});
for(const [name,mutate,code] of [
 ['wrong project',(x,o)=>{o.projectId='another-project'},'PROJECT_SCOPE_MISMATCH'],
 ['unknown schema',x=>x.schema='cineweave.director-input/v2','UNSUPPORTED_STUDIO_INPUT'],
 ['legacy without evidence',x=>delete x.provenance,'PROVENANCE_REQUIRED'],
 ['manifest tamper',x=>x.provenance.manifest_json+=' ','MANIFEST_SHA256_MISMATCH'],
 ['source body tamper',x=>x.provenance.story_sources[0].content.title='changed','SOURCE_SHA256_MISMATCH'],
 ['source version tamper',x=>x.provenance.story_sources[0].version++,'SOURCE_VERSION_MISMATCH'],
 ['cross project nested',x=>x.provenance.story_sources[0].project_id='other','PROJECT_SCOPE_MISMATCH'],
 ['source omitted',x=>x.provenance.story_sources.pop(),'SOURCE_SET_MISMATCH'],
 ['duplicate source',x=>x.provenance.story_sources.push(x.provenance.story_sources[0]),'DUPLICATE_SOURCE'],
 ['cast alteration',x=>x.cast[0].actor.identity_revision++,'SCENE_EXPORT_MISMATCH'],
 ['look alteration',x=>x.cast[0].look.revision++,'SCENE_EXPORT_MISMATCH'],
 ['lookbook tamper',x=>x.provenance.lookbook_sources[0].json+=' ','LOOKBOOK_SHA256_MISMATCH'],
 ['missing media',x=>x.media=[],'MEDIA_SOURCE_MISSING'],
 ['bad media hash',x=>x.media[0].sha256='0'.repeat(64),'MEDIA_SHA256_INVALID'],
 ['stale export',x=>x.provenance.source_status='needs_review','SOURCE_STALE'],
 ['fake video',x=>x.generation_status='COMPLETED','GENERATION_CLAIM_REJECTED'],
])test('rejects '+name,()=>{const x=fixture(),o=opts(x);mutate(x,o);rejected(()=>adaptStudioInput(x,o),code)});
test('rehash cannot bypass Studio scene casting identity link',()=>{
 const x=fixture(),m=JSON.parse(x.provenance.manifest_json);m.production.scenes[0].cast[0].actor.identity_revision++;x.cast=m.production.scenes[0].cast;x.provenance.manifest_json=JSON.stringify(m);x.handoff.sha256=hash(x.provenance.manifest_json);
 rejected(()=>adaptStudioInput(x,opts(x)),'CAST_IDENTITY_MISMATCH');
});
test('new verified snapshot invalidates old task without silently repinning it',()=>{
 const x=fixture(),t=adaptStudioInput(x,opts(x)),next=fixture();next.handoff.id='another-handoff';
 assert.equal(checkTaskFreshness(t,next).status,'needs_review');assert.equal(t.sourceRefs.handoff.id,x.handoff.id);
 rejected(()=>traceShotEdit(t,{shotId:'shot.001',expectedRevision:0,design:{},currentInput:next}),'SOURCE_STALE');
});
test('shot edits retain source pins and immutable history, reject conflicts/tampering',async()=>{
 const x=fixture(),t=adaptStudioInput(x,opts(x));const design=JSON.parse(fs.readFileSync(new URL('../skills/cineweave-director/resources/contracts/examples/shot-spec.json',import.meta.url)));
 const valid=await validatePayload(schema('shot-spec'),design);assert.equal(valid.valid,true,JSON.stringify(valid.errors));
 const a=traceShotEdit(t,{shotId:'shot.001',expectedRevision:0,design,currentInput:x});const b=traceShotEdit(a,{shotId:'shot.001',expectedRevision:1,design:{...design,version:2,purpose:'[FIXTURE] explicitly authored revised purpose'},currentInput:x});
 assert.equal(validateStudioTask(b).valid,true);assert.equal(JSON.stringify(b.sourceRefs),JSON.stringify(t.sourceRefs));assert.equal(t.shots[0].revision,0);assert.equal(b.shots[0].history[1].design.version,1);assert.equal(b.status,'design_requires_validation');
 rejected(()=>traceShotEdit(a,{shotId:'shot.001',expectedRevision:0,design,currentInput:x}),'SHOT_VERSION_CONFLICT');
 b.shots[0].design.camera={};rejected(()=>validateStudioTask(b),'SHOT_DESIGN_SHA256_MISMATCH');
});
test('task cannot relabel inherited scene or claim source authenticity/production approval',()=>{
 for(const mutate of [x=>x.sceneContent.body='replaced',x=>x.sourceRefs.cast[0].actor.id='other']){const x=fixture(),t=adaptStudioInput(x,opts(x));mutate(t);assert.throws(()=>validateStudioTask(t));}
 const x=fixture(),t=adaptStudioInput(x,opts(x));t.productionReady=true;rejected(()=>validateStudioTask(t),'UNSUPPORTED_APPROVAL_CLAIM');
});

import {validateStudioShotDesign} from '../scripts/validate-output.mjs';
import {sha256Canonical} from '../scripts/canonical-json.mjs';
const example=name=>JSON.parse(fs.readFileSync(new URL('../skills/cineweave-director/resources/contracts/examples/'+name+'.json',import.meta.url)));
function authoredDesign(){
 const source=fixture(),task=adaptStudioInput(source,opts(source)),characterSpec=example('character-spec'),appearanceState=example('character-appearance-state'),document=example('character-binding'),design=example('shot-spec');
 const cref={characterId:characterSpec.characterId,version:characterSpec.version,contentHash:sha256Canonical(characterSpec)};
 appearanceState.characterSpecRef=cref;document.characterSpecRef=cref;document.appearanceStateRef={appearanceStateId:appearanceState.appearanceStateId,version:appearanceState.version,contentHash:sha256Canonical(appearanceState)};
 design.bindings.characters=[{kind:'character_binding',id:document.bindingId,version:1,contentHash:sha256Canonical(document)}];
 const traced=traceShotEdit(task,{shotId:'shot.001',expectedRevision:0,design,currentInput:source});
 const bindings=[{studioInstanceId:source.cast[0].instance.id,revision:1,document,characterSpec,appearanceState}];
 return {source,task:traced,bindings};
}
test('director-authored existing contracts validate into exact inherited source bindings',async()=>{
 const f=authoredDesign(),r=await validateStudioShotDesign(f.task,{shotId:'shot.001',currentInput:f.source,bindings:f.bindings});
 assert.equal(r.valid,true,JSON.stringify(r.errors));assert.equal(r.sourceBindings[0].studio.actor.identity_revision,f.source.cast[0].actor.identity_revision);assert.equal(r.sourceBindings[0].studio.look.revision,f.source.cast[0].look.revision);assert.equal(r.productionReady,false);assert.ok(r.unverified.length>0);
});
test('missing authored performance and mismatched binding reference fail final design validation',async()=>{
 for(const mutate of [f=>delete f.bindings[0].document.performanceState,f=>f.bindings[0].characterSpec.version++,f=>f.bindings[0].studioInstanceId='foreign-instance']){
  const f=authoredDesign();mutate(f);const r=await validateStudioShotDesign(f.task,{shotId:'shot.001',currentInput:f.source,bindings:f.bindings});assert.equal(r.valid,false);
 }
});

function repin(x, source) {
 source.sha256=hash(JSON.stringify(source.content));
 const m=JSON.parse(x.provenance.manifest_json);
 const old=m.production.sources.find(r=>r.id===source.id);Object.assign(old,{sha256:source.sha256});
 for(const scene of m.production.scenes){if(scene.scene.id===source.id)scene.scene.sha256=source.sha256;for(const c of scene.cast)for(const k of ['instance','role','casting','appearance'])if(c[k].id===source.id)c[k].sha256=source.sha256;}
 x.scene=m.production.scenes.find(s=>s.scene.id===x.scene.id).scene;x.cast=m.production.scenes.find(s=>s.scene.id===x.scene.id).cast;
 x.provenance.manifest_json=JSON.stringify(m);x.handoff.sha256=hash(x.provenance.manifest_json);
}
for(const [name,mutate,code] of [
 ['identity evidence substitution',x=>{x.provenance.identity_sources[0].face_asset_id='b'.repeat(64)},'IDENTITY_SOURCE_MISMATCH'],
 ['identity confirmation digest',x=>{x.provenance.identity_sources[0].confirmation_digest='b'.repeat(64)},'IDENTITY_CONFIRMATION_MISMATCH'],
 ['look from another book',x=>{x.provenance.look_sources[0].lookbook_id='other-book'},'LOOK_SOURCE_MISMATCH'],
 ['look evidence changed',x=>{x.provenance.look_sources[0].json+=' '},'LOOK_SOURCE_MISMATCH'],
 ['instance role rehash',x=>{const s=x.provenance.story_sources.find(s=>s.kind==='instance');s.content.fields.character_id='other-role';repin(x,s)},'INSTANCE_ROLE_MISMATCH'],
 ['appearance target rehash',x=>{const s=x.provenance.story_sources.find(s=>s.kind==='appearance');s.content.spec.target_id='other-scene';repin(x,s)},'APPEARANCE_TARGET_MISMATCH'],
 ['appearance casting pin rehash',x=>{const s=x.provenance.story_sources.find(s=>s.kind==='appearance');s.content.sources=[];repin(x,s)},'APPEARANCE_CAST_PIN_MISMATCH'],
 ['incorrect source kind',x=>{x.provenance.story_sources.find(s=>s.kind==='instance').kind='character'},'CAST_SOURCE_MISMATCH'],
])test('semantic verification rejects '+name,()=>{const x=fixture();mutate(x);rejected(()=>adaptStudioInput(x,opts(x)),code)});
test('task routing, freshness and status cannot be relabeled',()=>{
 for(const mutate of [t=>t.route='render',t=>t.freshness='current',t=>t.targetContracts=[],t=>t.nextRoutes=[],t=>t.status='approved']){const x=fixture(),t=adaptStudioInput(x,opts(x));mutate(t);assert.throws(()=>validateStudioTask(t));}
});

import {isStudioShotValidationCurrent} from '../scripts/validate-output.mjs';
test('nonempty shot bindings require all documents and old validation expires on edit',async()=>{
 const f=authoredDesign();
 assert.equal((await validateStudioShotDesign(f.task,{shotId:'shot.001',currentInput:f.source,bindings:[]})).valid,false);
 const result=await validateStudioShotDesign(f.task,{shotId:'shot.001',currentInput:f.source,bindings:f.bindings});
 assert.equal(isStudioShotValidationCurrent(f.task,result,{currentInput:f.source}),true);
 const next=traceShotEdit(f.task,{shotId:'shot.001',expectedRevision:1,design:{...f.task.shots[0].design,version:2,purpose:'[FIXTURE] revised'},currentInput:f.source});
 assert.equal(isStudioShotValidationCurrent(next,result,{currentInput:f.source}),false);
});
test('actual two-role Studio export allows a shot using only one scene character',async()=>{
 const source=JSON.parse(fs.readFileSync(new URL('./fixtures/studio-director-input-multi.json',import.meta.url)));
 assert.equal(source.cast.length,2);assert.notEqual(source.cast[0].role.id,source.cast[1].role.id);
 const task=adaptStudioInput(source,opts(source)),f=authoredDesign();
 const edited=traceShotEdit(task,{shotId:'shot.001',expectedRevision:0,design:f.task.shots[0].design,currentInput:source});
 f.bindings[0].studioInstanceId=source.cast[1].instance.id;
 const result=await validateStudioShotDesign(edited,{shotId:'shot.001',currentInput:source,bindings:f.bindings});
 assert.equal(result.valid,true,JSON.stringify(result.errors));assert.equal(result.sourceBindings.length,1);assert.equal(result.sourceBindings[0].studioInstanceId,source.cast[1].instance.id);
});

// Synthetic v3 overlay on the existing, non-production Studio fixture.
function structureFixture({count=3,withEpisode=true,mutate=()=>{},base=fixture()}={}) {
 const x=structuredClone(base),m=JSON.parse(x.provenance.manifest_json),p=m.production;
 const bare=({id,version,sha256})=>({id,version,sha256});
 const link=r=>({kind:'item',item_id:r.id,version:r.version,sha256:r.sha256});
 const add=(kind,id,spec,sources)=>{
  const content={title:'[FIXTURE] '+id,body:'[FIXTURE] 单场结构测试',spec,sources};
  const row={id,version:1,sha256:hash(JSON.stringify(content)),content};
  p.sources.push(bare(row));
  x.provenance.story_sources.push({project_id:x.project_id,kind,...row});
  return row;
 };
 const scene={...x.scene,content:x.provenance.story_sources.find(s=>s.id===x.scene.id).content};
 const episode=withEpisode?add('episode','ep.1',{number:1,scene_ids:[scene.id]},[link(scene)]):null;
 const shots=Array.from({length:count},(_,i)=>{
  const spec=episode?{episode_id:episode.id,scene_id:scene.id,number:i+1,duration_ms:4000,action:'停步',cast:scene.content.spec.cast}:
    {scene_id:scene.id,sequence:i+1,visual:'停步'};
  const sources=episode?[link(episode),link(scene)]:[link(scene)];
  mutate(spec,sources,i);
  return add('shot','shot.'+(i+1),spec,sources);
 });
 m.schema_version=3;
 m.script_episode={episode_id:episode?.id??null,revision:episode?1:0};
 x.structure={scene,episode,shots};
 p.structure={shot_refs:shots.map(bare),scenes:[x.structure]};
 x.provenance.manifest_json=JSON.stringify(m);x.handoff.sha256=hash(x.provenance.manifest_json);
 return x;
}
const intake=(x,shotIds=[])=>adaptStudioInput(x,{...opts(x),shotIds});
test('v3: structured shots carry exact provenance into both schemas; old envelopes are unchanged',async()=>{
 const x=structureFixture(),t=intake(x);
 for(const [name,payload] of [['studio-director-input',x],['studio-shot-task',t]]){
  const r=await validatePayload(schema(name),payload);assert.equal(r.valid,true,JSON.stringify(r.errors));
 }
 assert.deepEqual(t.shots.map(s=>s.shotId),['shot.1','shot.2','shot.3']);
 assert.equal(t.sourceInput.structure.shots[1].content.spec.duration_ms,4000);
 assert.equal(t.sourceInput.structure.shots[1].content.spec.action,'停步');
 assert.ok(t.shots.every((s,i)=>s.sourceShot.sha256===x.structure.shots[i].sha256&&s.design===null));
 assert.equal(validateStudioTask(t).valid,true);assert.equal(t.productionReady,false);
 const old=intake(fixture(),['planned.1']);assert.equal('sourceShot' in old.shots[0],false);
 assert.equal(intake(structureFixture({count:0})).shots.length,0);
 assert.equal(intake(structureFixture({withEpisode:false})).shots.length,3);
});
test('v3: task subsets preserve Studio order and cannot substitute IDs or source revisions',()=>{
 const x=structureFixture(),task=intake(x,['shot.2']);
 assert.equal(task.shots.length,1);assert.equal(validateStudioTask(task).valid,true);
 rejected(()=>intake(x,['foreign']),'SHOT_SCOPE_MISMATCH');
 rejected(()=>intake(x,['shot.3','shot.1']),'SHOT_SCOPE_MISMATCH');
 task.shots[0].sourceShot.version++;
 rejected(()=>validateStudioTask(task),'SHOT_SOURCE_MISMATCH');
});
test('v3: wrong selected scene, altered order or missing extension cannot silently downgrade',()=>{
 for(const mutate of [x=>x.structure.scene.version++,x=>x.structure.shots.reverse(),x=>x.structure.shots.pop(),
   x=>x.structure.shots[1].content.spec.duration_ms++,x=>x.structure.episode.id='ep.2']){
  const x=structureFixture();x.structure=structuredClone(x.structure);mutate(x);rejected(()=>intake(x),'STRUCTURE_EXPORT_MISMATCH');
 }
 const x=structureFixture();delete x.structure;rejected(()=>intake(x),'STRUCTURE_REQUIRED');
 const old=fixture();old.structure=structureFixture().structure;rejected(()=>intake(old),'UNEXPECTED_STRUCTURE');
});
test('v3: rehashed cross-scope dependencies and incorrect frozen shot pins fail',()=>{
 for(const [mutate,code] of [
   [(spec,sources)=>sources[1].version++,'SHOT_SCENE_MISMATCH'],
   [(spec,sources)=>sources[0].sha256='0'.repeat(64),'SHOT_EPISODE_MISMATCH'],
   [spec=>spec.episode_id='ep.2','SHOT_EPISODE_MISMATCH'],
   [spec=>spec.cast=['other.instance'],'SHOT_CAST_MISMATCH'],
   [spec=>spec.scene_id='different.scene','STRUCTURE_SHOT_REFS_MISMATCH']
 ])rejected(()=>intake(structureFixture({mutate})),code);
 const x=structureFixture(),m=JSON.parse(x.provenance.manifest_json);
 m.production.structure.shot_refs[1].version++;
 x.provenance.manifest_json=JSON.stringify(m);x.handoff.sha256=hash(x.provenance.manifest_json);
 rejected(()=>intake(x),'STRUCTURE_SHOT_REFS_MISMATCH');
});

// Frozen actual wire fixture: Studio v19 (source 80abae0), local SQLite test
// client through POST /handoffs and GET /handoffs/:id/director-input.
// The Lantern workshop is synthetic; no user project or media is included.
test('actual v19 structured HTTP fixture preserves exact episode and shot pins, action and duration',async()=>{
 const x=JSON.parse(fs.readFileSync(new URL('./fixtures/studio-director-input-v19-structured.json',import.meta.url)));
 const before=JSON.stringify(x),t=intake(x),ids=x.structure.shots.map(s=>s.id);
 assert.equal(x.cast.length,0);assert.equal(x.media.length,0);assert.equal(ids.length,3);
 assert.deepEqual(t.shots.map(s=>s.shotId),ids);
 assert.deepEqual(t.shots.map(s=>s.sourceShot),x.structure.shots.map(({id,version,sha256})=>({id,version,sha256})));
 assert.deepEqual(t.sourceInput.structure.shots.map(s=>s.content.spec.action),['抬起窗帘','停步看向光线','拿起工作单']);
 assert.deepEqual(t.sourceInput.structure.shots.map(s=>s.content.spec.duration_ms),[2000,4000,3000]);
 for(const [name,payload] of [['studio-director-input',x],['studio-shot-task',t],['studio-shot-task',intake(x,[ids[0],ids[2]])]]){
  const r=await validatePayload(schema(name),payload);assert.equal(r.valid,true,JSON.stringify(r.errors));
 }
 assert.equal(validateStudioTask(t).valid,true);assert.equal(t.productionReady,false);
 assert.equal(t.sourceAuthorityVerified,false);assert.equal(t.mediaBytesVerifiedByConsumer,false);
 assert.equal(t.generationStatus,'NOT_EXECUTED');assert.equal(JSON.stringify(x),before);
 rejected(()=>intake(x,[ids[2],ids[0]]),'SHOT_SCOPE_MISMATCH');
});
test('v3: direct CLI adapter rejects malformed structure, over-budget shots or unsupported versions',()=>{
 for(const [mutate,code] of [
  [m=>m.schema_version=4,'UNSUPPORTED_HANDOFF_VERSION'],
  [m=>m.script_episode.revision=-1,'SCRIPT_EPISODE_MISMATCH'],
  [m=>m.production.structure.unexpected=true,'INVALID_STRUCTURE'],
  [m=>m.production.structure.scenes[0].extra='bad','INVALID_STRUCTURE_SCENE'],
  [m=>m.production.structure.scenes[0].shots[0].extra='bad','INVALID_STRUCTURED_SOURCE'],
 ]){
  const x=structureFixture(),m=JSON.parse(x.provenance.manifest_json);mutate(m);
  x.structure=m.production.structure.scenes[0];x.provenance.manifest_json=JSON.stringify(m);x.handoff.sha256=hash(x.provenance.manifest_json);
  rejected(()=>intake(x),code);
 }
 rejected(()=>intake(structureFixture({count:101})),'INVALID_STRUCTURE');
});

test('v3: authored design must bind the explicit frozen shot cast, not another role in the same scene',async()=>{
 const multi=JSON.parse(fs.readFileSync(new URL('./fixtures/studio-director-input-multi.json',import.meta.url)));
 const actor=multi.cast[0].instance.id,other=multi.cast[1].instance.id;
 const f=authoredDesign();
 const build=(cast)=>{
  const x=structureFixture({base:multi,mutate:spec=>{spec.cast=cast;}}),t=intake(x,['shot.1']);
  return {x,task:traceShotEdit(t,{shotId:'shot.1',expectedRevision:0,design:f.task.shots[0].design,currentInput:x})};
 };
 const yes=build([actor]),bindings=structuredClone(f.bindings);
 bindings[0].studioInstanceId=actor;
 const accepted=await validateStudioShotDesign(yes.task,{shotId:'shot.1',currentInput:yes.x,bindings});
 assert.equal(accepted.valid,true,JSON.stringify(accepted.errors));
 bindings[0].studioInstanceId=other;
 const foreign=await validateStudioShotDesign(yes.task,{shotId:'shot.1',currentInput:yes.x,bindings});
 assert.equal(foreign.valid,false);assert.ok(foreign.errors.includes('SHOT_CAST_BINDING_SCOPE_MISMATCH'));
 const noCast=build([]);
 const forbidden=await validateStudioShotDesign(noCast.task,{shotId:'shot.1',currentInput:noCast.x,bindings});
 assert.equal(forbidden.valid,false);assert.ok(forbidden.errors.includes('SHOT_CAST_BINDING_SCOPE_MISMATCH'));
 const both=build([actor,other]);
 const incomplete=await validateStudioShotDesign(both.task,{shotId:'shot.1',currentInput:both.x,bindings});
 assert.equal(incomplete.valid,false);assert.ok(incomplete.errors.includes('SHOT_CAST_BINDINGS_INCOMPLETE'));
});
