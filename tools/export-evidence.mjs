// Import only synthetic geometry and observation fields from local runs.
// Usage: node tools/export-evidence.mjs /path/to/illustrator-pathfinder [dataset-stem]
import fs from "node:fs";
import path from "node:path";
import {createHash} from "node:crypto";
const source=process.argv[2];
if(!source)throw Error("Source research directory required");
const stem=process.argv[3]??"observations";
if(!/^[a-z][a-z0-9-]{0,63}$/.test(stem))throw Error("Invalid dataset stem");
const dataFile="research/data/"+stem+".jsonl",manifestFile="research/data/"+(stem==="observations"?"manifest":stem+"-manifest")+".json";
if(fs.existsSync(dataFile)||fs.existsSync(manifestFile))throw Error("Refusing to overwrite a published dataset");
const root=path.join(source,"evidence");
const read=p=>fs.readFileSync(p,"utf8").replace(/^\uFEFF/,"");
const fields=(o,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(o,k)).map(k=>[k,o[k]]));
const node=o=>({...fields(o,["type","name","z","geometric","visible","control","opacity","closed","filled","stroked","evenodd","area","polarity","clipping","clipped","fill","stroke","strokeWidth","points"]),children:(o.children??[]).map(node)});
const snapshot=o=>({...fields(o,["pathCount","compoundCount","groupCount"]),roots:(o.roots??[]).map(node)});
const batches=[],cases=[];
for(const id of fs.readdirSync(root).sort()){
  const dir=path.join(root,id),result=path.join(dir,"results.jsonl"),receipt=path.join(dir,"receipt.json");
  if(!fs.existsSync(result)||!fs.existsSync(receipt))continue;
  const r=JSON.parse(read(receipt));
  if(!r.ok)continue;
  const rows=read(result).trim().split(/\r?\n/).map(JSON.parse),h=rows[0],f=rows.at(-1);
  if(h.type!=="header"||f.type!=="footer"||h.runId!==id||!f.cleanup||!r.result?.value?.cleanup||
    h.baselineDocuments!==f.documentsAfter||rows.length!==h.caseCount+2||f.errors!==0||f.completed!==h.caseCount)
    throw Error("Uncertified batch: "+id);
  const batch=batches.length+1;
  batches.push({batch,version:h.version,build:h.build,route:h.route,coordinateSystem:h.coordinateSystem,count:h.caseCount,cleanup:true});
  for(const row of rows.slice(1,-1)){
    if(row.type!=="case"||row.error||!row.source||!row.expanded)throw Error("Invalid case");
    cases.push({batch,id:row.id,spec:fields(row.spec,["family","id","op","command","operands","meta"]),source:snapshot(row.source),expanded:snapshot(row.expanded),...(row.live?{live:snapshot(row.live)}:{})});
  }
}
const jsonl=cases.map(x=>JSON.stringify(x)).join("\n")+"\n";
// Reject accidental machine paths, emails, secrets, or runtime identifiers.
if(/(?:[A-Za-z]:\\\\|\/Users\/|\/home\/|@gmail\.com|ghp_[A-Za-z0-9]|illustrator:[a-f0-9]{12})/i.test(jsonl))throw Error("Unexpected private metadata");
fs.mkdirSync("research/data",{recursive:true});
if(!cases.length)throw Error("No complete evidence batches");
fs.writeFileSync(dataFile,jsonl,{flag:"wx"});
const manifest={schema:1,executions:cases.length,uniqueFixtures:new Set(cases.map(c=>c.id)).size,batches,sha256:createHash("sha256").update(jsonl).digest("hex")};
fs.writeFileSync(manifestFile,JSON.stringify(manifest,null,2)+"\n",{flag:"wx"});
console.log(JSON.stringify({executions:manifest.executions,uniqueFixtures:manifest.uniqueFixtures,batches:batches.length,bytes:Buffer.byteLength(jsonl)}));