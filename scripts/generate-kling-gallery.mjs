#!/usr/bin/env node
// Build the private offline copy from the local frames and stills. Never fetch or distribute media.
import { copyFile, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { readStyleInventory, VIDEO_MODELS } from "../skills/cineweave-director/scripts/read-style-card.mjs";

const all = process.argv.includes("--all");
const kling = new URL("../.build/kling-style-library/", import.meta.url);
const root = all ? new URL("../video-style-library/", kling) : kling;
const cards = (await readStyleInventory()).filter(card => card.style && (all || card.id.startsWith("KL")));
const heading = all ? "视频视觉风格库" : "Kling 4.5 动漫风格库";
const styles = new Set(cards.map(card => card.style));
const records = [], hashes = new Set(), data = [];
for (const { id, name, text, revision, family, style, stylePrompt, aliases, fit } of cards) {
  const model = VIDEO_MODELS[id.slice(0, 2)] ?? null;
  const [, title, source, w, h] = text.match(/^\[([^\]]+)\]\((https:\/\/[^)]+)\)(?: · (\d+)×(\d+))?/mu);
  const frames = [];
  const line = label => text.split("\n").find(row => row.startsWith(label)).slice(label.length).trim();
  const refs = model
    ? [...text.matchAll(/\[([ABC]) ([\d.]+)s\]\((https:\/\/[^)]+\.mp4)#t=\2\)/gu)]
      .map(([,label,time,clip])=>({ label, time, clip, width:+w, height:+h }))
    : [...text.matchAll(/\[([ABC]) (\d+)×(\d+)\]\((https:\/\/[^)]+)\)/gu)]
      .map(([,label,width,height,image])=>({ label, image, width:+width, height:+height }));
  for (const ref of refs) {
    const { label, time, clip, image, width, height } = ref;
    const file = 'frames/' + id + '-' + label + (image ? '.jpg' : '.png');
    if (all && id.startsWith("KL")) await copyFile(new URL(file, kling), new URL(file, root));
    const bytes = await readFile(new URL(file, root));
    if (image ? bytes.readUInt16BE(0) !== 0xffd8 :
        bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" ||
        bytes.readUInt32BE(16) !== width || bytes.readUInt32BE(20) !== height) {
      throw new Error("Unexpected frame format or size: " + file);
    }
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    if (hashes.has(sha256)) throw new Error("Duplicate frame: " + file);
    hashes.add(sha256);
    const media = image ? {image} : {clip, seconds:Number(time)};
    records.push({id, family, style, model, revision, name, file, source, ...media, width, height, sha256});
    frames.push({...ref, file, caption:line("- " + label)});
  }
  const prompts = [...text.matchAll(/\x60{3}text\n([\s\S]*?)\n\x60{3}/gu)].map(match => match[1]);
  if (frames.length !== 3 || prompts.length !== 2) throw new Error("Incomplete card: " + id);
  data.push({id, model, name, source, title, family, style, aliases, fit, frames, prompts:[stylePrompt,...prompts], notes:["迁移","排除","复查"].map(key=>[key,line("**"+key+"**")])});
}

const page = `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${heading} · CineWeave</title>
<style>
*{box-sizing:border-box}html{scroll-padding-top:20px}body{margin:0;background:#111416;color:#f6f3e9;font:15px/1.7 system-ui,"Microsoft YaHei",sans-serif}
main{max-width:1600px;margin:auto;padding:2.5vw 3.4vw}header{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
small,figcaption a,.notes b{font:600 13px/1.5 monospace;letter-spacing:1px;color:#e6c290;margin-right:10px}
h1,h2{font-weight:600;letter-spacing:.025em;margin:0}h1{font-size:clamp(30px,4vw,58px)}h2{font-size:25px}
a{color:inherit;text-decoration:none}a:hover{color:#ffd69e;text-decoration:underline}
nav,.strip,.pair{display:grid;gap:16px}nav{grid-template-columns:repeat(5,minmax(0,1fr));margin:28px 0 10px}
nav a{font-weight:600;font-size:17px}nav img{display:block;width:100%;aspect-ratio:16/9;object-fit:contain;background:#08090a;margin-bottom:7px}
#tools{display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin-top:24px}
#families{display:flex;gap:5px;flex-wrap:wrap;margin-right:auto}
#families button,select,input{background:#252b30;color:inherit;border:1px solid transparent;border-radius:5px;padding:7px 10px;font:500 14px system-ui}
#families button:hover{border-color:#e6c290}#families button[aria-pressed=true]{background:#e6c290;color:#171513}
input{width:185px;min-width:0}input::placeholder{color:#b5b9bc}
nav{row-gap:26px}nav small{float:right;margin:4px 0;font-weight:400}
nav span{display:block;font:13px/1.6 system-ui;color:#aeb7bd;clear:both}
.pair .prompt:first-child{grid-column:1/-1;border-left:3px solid #e6c290}
#list:not(:empty){margin-top:24px}#list a.top{color:#e6c290}
#list section{margin-top:16px}#list .zoom img{aspect-ratio:16/10;object-fit:contain}
@media(max-width:1120px){nav{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(max-width:600px){nav{gap:15px 10px}nav small{font-size:11px;letter-spacing:0}input{flex:1}select{max-width:48%}main{padding:22px 14px}nav span,main>header div{font-size:12px}main>header div:last-child{display:none}}
.zoom img{height:auto;max-height:55vh;object-fit:contain}.prompt p{white-space:pre-line;overflow-wrap:anywhere}
header div,figcaption,footer,.top,main>p{color:#b5b9bc;font-size:14px}
section{border-top:1px solid #424342;margin-top:42px;padding-top:26px}
.strip{grid-template-columns:repeat(3,minmax(0,1fr));margin:20px 0}figure{margin:0}button{border:0;color:inherit;cursor:pointer;font:inherit}
.zoom{display:block;background:#08090a;padding:0;width:100%;cursor:zoom-in}.zoom img{width:100%;display:block}figcaption{margin-top:10px}
.notes{display:grid;grid-template-columns:auto 1fr;gap:5px 10px;align-items:baseline;margin:24px 0}
.pair{grid-template-columns:1fr 1fr}.prompt{background:#1d2226;padding:18px 20px}.prompt p{margin:10px 0;color:#dae0e2}
.copy,dialog button{background:#353b40;padding:4px 14px;border-radius:4px;font-size:14px}.copy:hover,dialog button:hover{background:#505960}
.top{display:inline-block;margin-top:16px}footer{margin-top:38px}dialog{border:none;background:#16191c;color:white;padding:14px;max-width:98vw}
dialog::backdrop{background:#000e}dialog img{display:block;max-width:92vw;max-height:79vh;margin:0 auto 12px}dialog header{justify-content:center}
@media(max-width:820px){nav{grid-template-columns:1fr 1fr}nav a{font-size:14px}.pair,.strip{grid-template-columns:1fr}.zoom img{max-height:70vh;object-fit:contain}h2{font-size:21px}}
</style>
<main id="index"><small>CINEWEAVE　/　FRAME STUDIES</small><h1>${heading}</h1>
<header><div>${styles.size} 种风格　·　${cards.length} 个实例　·　${records.length} 张参考图　·　${cards.length*3} 条提示词</div><div>2026.12.27　/　离线画册</div></header>
<div id="picker">
<div id="tools"><div id="families" role="group" aria-label="视觉门类"></div>
<input type="search" placeholder="搜题材、动作、风格或编号" aria-label="搜索风格">
<select id="source" aria-label="筛选参考来源"><option value="">所有来源</option></select></div>
<nav aria-label="视觉风格"></nav><p id="empty" hidden>没有匹配的参考。<button class="copy">清除筛选</button></p>
</div>
<div id="list"></div>
<footer>参考图取自公开展示片与官方剧照，权利归原权利人，仅供视觉研究。时间码以展示片为准，可能跨镜或经过剪辑。原创提示词未经模型实测。</footer>
</main><dialog><img alt=""><header><button id="prev">← 上一帧</button><a download>原图</a><button id="next">下一帧 →</button><button id="close">关闭</button></header></dialog>
<script>
const cards=DATA_HERE;
function add(parent,tag,text,props={}){
 const node=document.createElement(tag);
 node.textContent=text;
 Object.assign(node,props);
 parent.append(node);
 return node;
}
function link(parent,text,href){return add(parent,"a",text,{href,target:"_blank",rel:"noreferrer"})}
const modal=document.querySelector("dialog"), picker=document.querySelector("#picker");
const list=document.querySelector("#list"), nav=document.querySelector("nav");
const families=document.querySelector("#families"), search=document.querySelector("input");
const source=document.querySelector("#source"), empty=document.querySelector("#empty");
const priority=["三渲二","国风水墨","偶像韩剧","中式古装","中式仙侠"];
const covers={KR01:0,KL05:2,MG05:2,MG06:0,MG01:2,WN08:2,SD05:0,HW08:2,WN07:0,WN05:2};
const sources=new Map(cards.map(c=>[c.id.slice(0,2),c.model||"影视剧照"]));
for(const [value,name] of sources)add(source,"option",name,{value});
source.hidden=sources.size===1;
let current=0, shots=[], active="全部", filtered=[];
for(const name of ["全部",...new Set(cards.map(c=>c.family))]){
 add(families,"button",name,{onclick:()=>{active=name;catalog()}});
}
function catalog(){
 for(const button of families.children)button.setAttribute("aria-pressed",String(button.textContent===active));
 const keys=search.value.trim().toLowerCase().split(/[\\s、，,]+/);
 filtered=cards.filter(c=>(active==="全部"||c.family===active)&&c.id.startsWith(source.value)&&
   keys.every(key=>[c.name,c.id,c.family,c.model,...c.aliases,...c.fit.subjects,...c.fit.beats].some(v=>v?.toLowerCase().includes(key))));
 const styles=new Set([...priority,...filtered.map(c=>c.style)]);
 nav.replaceChildren();
 for(const style of styles){
  const group=filtered.filter(c=>c.style===style);
  if(!group.length)continue;
  const c=group[0], cover=c.frames[covers[c.id]??1];
  const item=add(nav,"a","",{href:"#"+encodeURIComponent(style)});
  add(item,"img","",{alt:"",loading:nav.children.length<=10?"eager":"lazy",src:cover.file});
  if(group.length>1)add(item,"small",group.length+" 例");
  item.append(style);
  add(item,"span",group.slice(0,2).map(v=>v.name.split("·")[1]).join(" / ")+(group.length>2?" 等":""));
 }
 empty.hidden=filtered.length>0;
}
search.oninput=source.onchange=catalog;
function reset(){active="全部";source.value=search.value="";catalog()}
empty.querySelector("button").onclick=reset;
function show(i){
 current=(i+shots.length)%shots.length;
 const shot=shots[current], link=modal.querySelector("a");
 modal.querySelector("img").src=link.href=shot.file;
 modal.querySelector("img").alt=shot.caption;
 link.textContent=shot.file.split("/")[1]+(shot.image?" · 保存剧照":" · "+shot.time+"s 保存原帧");
 if(!modal.open)modal.showModal();
}
function renderCard(c){
 const section=add(list,"section","",{id:c.id});
 const head=add(section,"header",""), h=add(head,"h2","");
 add(h,"small",c.id);h.append(c.name);
 const meta=add(head,"div","");
 add(meta,"small",c.model||"独立剧照 · 非连续画面");
 link(meta,c.title+" ↗",c.source);
 const strip=add(section,"div","",{className:"strip"});
 for(const f of c.frames){
  const fig=add(strip,"figure",""), btn=add(fig,"button","",{className:"zoom",title:"放大原帧",onclick:()=>show(shots.indexOf(f))});
  add(btn,"img","",{src:f.file,alt:f.caption,width:f.width,height:f.height});
  const caption=add(fig,"figcaption","");
  link(caption,f.label+"　"+(f.image?"原图":f.time+"s")+" ↗",f.image||f.clip+"#t="+f.time);
  caption.append(f.caption);
  add(caption,"span","　"+f.width+" × "+f.height).style.whiteSpace="nowrap";
 }
 const notes=add(section,"div","",{className:"notes"});
 add(notes,"b","适用");add(notes,"span",c.fit.subjects.slice(0,4).join("、")+"　·　"+c.fit.beats.slice(0,5).join("、"));
 for(const [label,rule] of c.notes){add(notes,"b",label);add(notes,"span",rule)}
 const pair=add(section,"div","",{className:"pair"});
 c.prompts.forEach((body,i)=>{
  const box=add(pair,"div","",{className:"prompt"}), bar=add(box,"header","");
  add(bar,"b",["风格提示词","首帧示例","图生视频示例"][i]);
  const button=add(bar,"button","复制",{className:"copy"}), p=add(box,"p",body);
  button.onclick=async()=>{
   try{await navigator.clipboard.writeText(body);button.textContent="已复制"}
   catch{const r=document.createRange();r.selectNodeContents(p);getSelection().removeAllRanges();getSelection().addRange(r);button.textContent="已选中，请手动复制"}
   setTimeout(()=>button.textContent="复制",2200);
  };
 });
 add(section,"a","← 返回风格库",{className:"top",href:"#index"});
}
function navigate(){
 modal.close();
 const raw=location.hash.slice(1);
 let target;
 try{target=decodeURIComponent(raw)}catch{target=""}
 if(sources.has(target)){reset();source.value=target;catalog()}
 const direct=cards.find(c=>c.id===target);
 let visible=direct?[direct]:filtered.filter(c=>c.style===target);
 if(!visible.length)visible=cards.filter(c=>c.style===target);
 picker.hidden=visible.length>0;
 list.replaceChildren();
 shots=visible.flatMap(c=>c.frames);
 if(visible.length){
  add(list,"a","← 返回风格库",{className:"top",href:"#index"});
  const siblings=cards.filter(c=>c.style===visible[0].style);
  if(siblings.length>visible.length){
   const more=add(list,"button","查看该风格全部 "+siblings.length+" 例",{className:"copy"});
   more.style.marginLeft="20px";
   more.onclick=()=>{reset();location.hash=encodeURIComponent(visible[0].style);navigate()};
  }
  visible.forEach(renderCard);
 }
 window.scrollTo(0,0);
}
catalog();
window.addEventListener("hashchange",navigate);
navigate();
document.querySelector("#close").onclick=()=>modal.close();
document.querySelector("#prev").onclick=()=>show(current-1);
document.querySelector("#next").onclick=()=>show(current+1);
modal.onkeydown=e=>{if(e.key==="ArrowLeft")show(current-1);if(e.key==="ArrowRight")show(current+1)};
</script></html>`.replace("DATA_HERE", () => JSON.stringify(data).replaceAll("<","\\u003c"));
await writeFile(new URL("frames.json", root), JSON.stringify(records, null, 2) + "\n");
await writeFile(new URL("index.html", root), page);
console.log("Verified " + records.length + " images. Wrote " + root.href + "index.html");
