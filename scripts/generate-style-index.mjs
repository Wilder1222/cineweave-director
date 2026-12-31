#!/usr/bin/env node
import { readFile,writeFile } from "node:fs/promises";
import {resolve} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
import {createStyleIndex,readStyleInventory} from "../skills/cineweave-director/scripts/read-style-card.mjs";

const root=fileURLToPath(new URL("../skills/cineweave-director/",import.meta.url));
const pathFor=folder=>resolve(folder,"resources/style-index.json");
const storyPath=folder=>resolve(folder,"resources/story-styles.tsv");
async function storyTable(folder) {
  const cards=await readStyleInventory({skillRoot:folder});
  const rows=cards.filter(card=>card.fit).map(card=>{
    const frame=card.text.match(/^- A\s+([^\n]+)/mu)?.[1]?.trim();
    const source=card.text.match(/\[A [^\]]+\]\((https:\/\/[^)\s]+)\)/u)?.[1];
    if(!frame || !source) throw Error("Missing reference A for "+card.id);
    const label=source.includes("#t=") ? "视频时间点" : "独立图片";
    const fields=[card.id+"@r"+card.revision,card.fit.media.join("/"),card.name,frame,"["+card.id+" "+label+"（未复看）]("+source+")"];
    if(fields.some(value=>/[\t\r\n]/u.test(value))) throw Error("Invalid story row "+card.id);
    return fields.join("\t");
  });
  return ["卡号\t媒介\t风格与题材\t参考画面 A\t参考图或视频时间点（整列复制）",...rows].join("\n")+"\n";
}
const serialize=async folder=>JSON.stringify(await createStyleIndex(folder))+"\n";
export async function verifyStyleIndex(folder=root) {
  if ((await readFile(pathFor(folder),"utf8"))!==await serialize(folder))
    throw Error("Style index differs from authored cards. Run node scripts/generate-style-index.mjs and npm run skills:sync");
  if ((await readFile(storyPath(folder),"utf8"))!==await storyTable(folder))
    throw Error("Story style table differs from authored cards. Run node scripts/generate-style-index.mjs and npm run skills:sync");
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  if(process.argv.length===2) {
    const index=await serialize(root), table=await storyTable(root);
    await writeFile(pathFor(root),index);
    await writeFile(storyPath(root),table);
  }
  else if(process.argv[2]!=="--check") throw Error("Expected --check or no args");
  await verifyStyleIndex();
  console.log("Style index verified");
}
